from fastapi import APIRouter

from .auth import DB, Owner
from .core import client_id, day, email, error, find_request, format_money, instant, iso, log, money, one_of, text, transaction, uid, utc

router = APIRouter(tags=["Requests, meetings and payments"])


@router.post("/requests")
def create_request(body: dict, db: DB, _: Owner):
    booking = bool(body.get("booking"))
    title = text(body.get("title"), "a request title")
    who = one_of("Client" if booking else body.get("owner") or "Client", ("You", "Client"), "owner")
    due = day(body.get("date"), "due date", required=not booking)
    follow = day(body.get("follow"), "follow-up date")
    reminder = email(body.get("reminderEmail"), required=False)
    request_id = uid()
    with transaction(db):
        client = client_id(db, body.get("client"))
        db.execute("""INSERT INTO requests(id, client_id, title, task_for, due_date, follow_date, agreed, booking, reminder_email, created_at)
            VALUES(?, ?, ?, ?, ?, ?, 0, ?, ?, ?)""", (request_id, client, title, who, due, follow, booking, reminder, iso()))
        log(db, client, "Requested " + title)
    return {"id": request_id}


@router.patch("/requests/{request_id}")
def update_request(request_id: str, body: dict, db: DB, _: Owner):
    with transaction(db):
        r = find_request(db, request_id)
        if not r:
            error(404)
        action, status, title = body.get("action"), r["status"], r["title"]
        waiting_since = r["waiting_since"] or r["created_at"]
        conflict = "This request has changed. Reload to see its current status."
        if action in ("approve", "changes") and body.get("reviewedAt") != waiting_since:
            error(409, "Reload the request to review the latest submission.")
        if action == "edit":
            title = text(body.get("title"), "a request title")
            due = day(body.get("date"), "due date", required=not r["booking"])
            follow = day(body.get("follow"), "follow-up date")
            agreed = bool(r["agreed"]) and due == r["due_date"]
            status = "requested" if status == "agreed" and not agreed else status
            db.execute("UPDATE requests SET title = ?, due_date = ?, follow_date = ?, agreed = ?, status = ? WHERE id = ?",
                       (title, due, follow, agreed, status, request_id))
            message = "Edited request " + title
        elif action == "reopen":
            if status != "done":
                error(409, conflict)
            if r["change_note"]:
                status = "changes_requested"
            elif r["submission"] or r["attachment_id"]:
                status = "submitted"
            else:
                status = "agreed" if r["agreed"] else "requested"
            db.execute("UPDATE requests SET status = ?, waiting_since = ? WHERE id = ?", (status, iso(), request_id))
            message = "Reopened " + title
        elif status == "done":
            error(409, conflict)
        elif action in ("approve", "complete"):
            if (action == "approve") != (status == "submitted"):
                error(409, conflict)
            db.execute("UPDATE requests SET status = 'done', follow_date = NULL WHERE id = ?", (request_id,))
            message = ("Approved " if action == "approve" else "Completed ") + title
        elif action == "changes":
            if status != "submitted":
                error(409, conflict)
            note = text(body.get("note"), "a note for the client", max_length=2000)
            db.execute("UPDATE requests SET status = 'changes_requested', change_note = ?, waiting_since = ? WHERE id = ?",
                       (note, iso(), request_id))
            message = f"Requested changes to {title} · {note}"
        elif action == "follow":
            db.execute("UPDATE requests SET follow_date = ? WHERE id = ?", (day(body.get("follow"), "follow-up date"), request_id))
            message = "Followed up on " + title
        else:
            error()
        log(db, r["client_id"], message)
    return {"ok": True}


@router.delete("/requests/{request_id}")
def delete_request(request_id: str, db: DB, _: Owner):
    with transaction(db):
        r = find_request(db, request_id)
        if not r:
            error(404)
        db.execute("DELETE FROM requests WHERE id = ?", (request_id,))
        if r["attachment_id"]:
            db.execute("DELETE FROM attachments WHERE id = ?", (r["attachment_id"],))
        log(db, r["client_id"], "Deleted request " + r["title"])
    return {"ok": True}


@router.post("/meetings")
def create_meeting(body: dict, db: DB, _: Owner):
    title = text(body.get("title"), "a meeting title")
    when = instant(body.get("when"), "meeting time", future=True)
    meeting_id = uid()
    with transaction(db):
        client = client_id(db, body.get("client"))
        dependency_id, request_id = body.get("dependency"), body.get("requestId")
        if dependency_id:
            dependency = find_request(db, dependency_id)
            if not dependency or dependency["client_id"] != client or dependency["status"] == "done":
                error(400, "Choose an open deliverable for this client.")
        if request_id:
            r = find_request(db, request_id)
            if not r or not r["booking"] or r["status"] == "done" or r["client_id"] != client:
                error(400, "The booking request was not found.")
            db.execute("UPDATE requests SET status = 'done' WHERE id = ?", (r["id"],))
        db.execute("INSERT INTO meetings(id, client_id, request_id, dependency_id, title, starts_at) VALUES(?, ?, ?, ?, ?, ?)",
                   (meeting_id, client, request_id or None, dependency_id or None, title, when))
        log(db, client, "Booked " + title)
    return {"id": meeting_id}


@router.patch("/meetings/{meeting_id}")
def update_meeting(meeting_id: str, body: dict, db: DB, _: Owner):
    reason = text(body.get("reason"), "a reason", max_length=500, required=False) or "Unrecorded"
    with transaction(db):
        m = db.execute("SELECT * FROM meetings WHERE id = ?", (meeting_id,)).fetchone()
        if not m or m["canceled"]:
            error(409, "This meeting is no longer scheduled.")
        if body.get("action") == "reschedule":
            when = instant(body.get("when"), "meeting time", future=True)
            actor = one_of(body.get("actor"), ("You", "Client"), "requester")
            dependency_id = body.get("dependency")
            if dependency_id:
                dependency = find_request(db, dependency_id)
                if not dependency or dependency["client_id"] != m["client_id"]:
                    error(400, "Choose a deliverable for this client.")
            db.execute("UPDATE meetings SET starts_at = ?, dependency_id = ? WHERE id = ?", (when, dependency_id or None, meeting_id))
            message = f"{actor} moved {m['title']} from {utc(m['starts_at'])} to {utc(when)}. Reason: {reason}"
        elif body.get("action") == "cancel":
            db.execute("UPDATE meetings SET canceled = 1 WHERE id = ?", (meeting_id,))
            message = f"Canceled {m['title']}. Reason: {reason}"
        else:
            error()
        log(db, m["client_id"], message)
    return {"ok": True}


def payment_details(body):
    label = text(body.get("label"), "a payment name", max_length=60)
    amount = money(body.get("amount"), "the amount")
    if not amount:
        error(400, "The amount must be more than zero.")
    due = day(body.get("due"), "due date")
    milestone = text(body.get("milestone"), "when it is due", required=False) or None
    return label, amount, due, milestone


def find_payment(db, payment_id):
    row = db.execute("""SELECT p.*, c.currency FROM payments p JOIN clients c ON c.id = p.client_id
        WHERE p.id = ?""", (payment_id,)).fetchone()
    if not row:
        error(404, "This payment no longer exists.")
    return row


@router.post("/payments")
def create_payment(body: dict, db: DB, _: Owner):
    label, amount, due, milestone = payment_details(body)
    payment_id = uid()
    with transaction(db):
        client = client_id(db, body.get("client"), allow_archived=True)
        currency = db.execute("SELECT currency FROM clients WHERE id = ?", (client,)).fetchone()["currency"]
        position = db.execute("SELECT COALESCE(MAX(position), -1) + 1 AS next FROM payments WHERE client_id = ?", (client,)).fetchone()["next"]
        db.execute("""INSERT INTO payments(id, client_id, label, amount, due_date, milestone, position, created_at)
            VALUES(?, ?, ?, ?, ?, ?, ?, ?)""", (payment_id, client, label, amount, due, milestone, position, iso()))
        log(db, client, f"Added payment {label} · {format_money(amount, currency)}")
    return {"id": payment_id}


@router.patch("/payments/{payment_id}")
def update_payment(payment_id: str, body: dict, db: DB, _: Owner):
    with transaction(db):
        p = find_payment(db, payment_id)
        action = body.get("action")
        if action == "paid":
            paid_on = day(body.get("paidOn"), "payment date", required=True)
            db.execute("UPDATE payments SET paid_on = ? WHERE id = ?", (paid_on, payment_id))
            message = f"Received {p['label']} · {format_money(p['amount'], p['currency'])} on {paid_on}"
        elif action == "unpaid":
            db.execute("UPDATE payments SET paid_on = NULL WHERE id = ?", (payment_id,))
            message = f"Marked {p['label']} as not received"
        elif action == "edit":
            label, amount, due, milestone = payment_details(body)
            db.execute("""UPDATE payments SET label = ?, amount = ?, last_reminded_on = CASE WHEN due_date IS ?
                THEN last_reminded_on END, due_date = ?, milestone = ? WHERE id = ?""", (label, amount, due, due, milestone, payment_id))
            message = f"Updated payment {label} · {format_money(amount, p['currency'])}"
        else:
            error()
        log(db, p["client_id"], message)
    return {"ok": True}


@router.delete("/payments/{payment_id}")
def delete_payment(payment_id: str, db: DB, _: Owner):
    with transaction(db):
        p = find_payment(db, payment_id)
        db.execute("DELETE FROM payments WHERE id = ?", (payment_id,))
        log(db, p["client_id"], f"Removed payment {p['label']} · {format_money(p['amount'], p['currency'])}")
    return {"ok": True}
