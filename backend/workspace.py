import re

from fastapi import APIRouter, Response

from . import proposals
from .auth import DB, Owner
from .integrations import email_configured
from .core import CURRENCIES, WAITING_ON, client_id, day, email, error, format_date, format_money, iso, log, money, one_of, setting, text, transaction, uid

router = APIRouter(tags=["Workspace"])


@router.get("/workspace")
def workspace(response: Response, db: DB, _: Owner):
    response.headers["Cache-Control"] = "no-store"
    clients = db.execute("SELECT * FROM clients ORDER BY name").fetchall()
    notes = db.execute("""SELECT n.id, c.name AS client, n.body, n.created_at AS createdAt, n.updated_at AS updatedAt
        FROM client_notes n JOIN clients c ON c.id = n.client_id ORDER BY n.created_at DESC, n.rowid DESC""").fetchall()
    histories = {note["id"]: note.setdefault("history", []) for note in notes}
    for revision in db.execute("SELECT note_id, revision, body, saved_at AS savedAt FROM client_note_revisions ORDER BY note_id, revision DESC"):
        histories[revision.pop("note_id")].append(revision)
    requests = db.execute(f"""SELECT r.*, c.name AS client, {WAITING_ON} FROM requests r
        JOIN clients c ON c.id = r.client_id ORDER BY r.created_at""")
    payments = db.execute("""SELECT p.*, c.name AS client FROM payments p JOIN clients c ON c.id = p.client_id ORDER BY p.position""")
    meetings = db.execute("""SELECT m.*, c.name AS client FROM meetings m JOIN clients c ON c.id = m.client_id ORDER BY m.starts_at""")
    history = db.execute("""SELECT h.id, c.name AS client, h.message, h.at AS time FROM history h
        JOIN clients c ON c.id = h.client_id ORDER BY h.at DESC LIMIT 1000""").fetchall()
    for entry in history:
        entry["message"] = re.sub(r"\b\d{4}-\d\d-\d\d(?:T\d\d:\d\d:\d\d(?:\.\d+)?Z)?\b",
            lambda match: format_date(match[0][:10]) + (f" {match[0][11:16]} UTC" if "T" in match[0] else ""), entry["message"])

    return {
        "clients": [c["name"] for c in clients],
        "contacts": {c["name"]: {"name": c["contact_name"], "email": c["contact_email"],
                               "phone": c["phone"], "company": c["company"]} for c in clients},
        "notes": notes,
        "archived": [c["name"] for c in clients if c["archived"]],
        "deals": {c["name"]: {"fee": c["fee"], "currency": c["currency"],
                             "start": c["start_date"] or "", "end": c["end_date"] or ""} for c in clients},
        "payments": [{"id": p["id"], "client": p["client"], "label": p["label"], "amount": p["amount"],
                      "due": p["due_date"] or "", "milestone": p["milestone"] or "", "paidOn": p["paid_on"] or ""} for p in payments],
        "requests": [{**request_view(r), "client": r["client"], "follow": r["follow_date"] or "",
                      "personal": r["task_for"] == "You", "waitingSince": r["waiting_since"] or r["created_at"],
                      "createdAt": r["created_at"], "reminderEmail": r["reminder_email"] or "",
                      "attachment": {"id": r["attachment_id"], "name": r["attachment_name"]} if r["attachment_id"] else None}
                     for r in requests],
        "meetings": [{**meeting_view(m), "client": m["client"], "dependency": m["dependency_id"] or "",
                      "requestId": m["request_id"] or ""} for m in meetings],
        "history": history,
        "bookingUrl": setting(db, "bookingUrl"),
        "proposals": proposals.owner_list(db),
        "canEmail": email_configured(),
    }


def request_view(r):
    return {"id": r["id"], "title": r["title"], "date": r["due_date"] or "", "status": r["status"],
            "changeNote": r["change_note"] or "", "done": r["status"] == "done", "owner": r["owner"],
            "agreed": bool(r["agreed"]), "booking": bool(r["booking"]), "submission": r["submission"] or ""}


def meeting_view(m):
    return {"id": m["id"], "title": m["title"], "when": m["starts_at"], "canceled": bool(m["canceled"])}


@router.post("/clients")
def create_client(body: dict, db: DB, _: Owner):
    name = text(body.get("name"), "a client name")
    with transaction(db):
        existing = db.execute("SELECT name, archived FROM clients WHERE name = ?", (name,)).fetchone()
        if existing:
            suffix = " is archived. Restore them from the archived list instead." if existing["archived"] else " already exists."
            error(409, existing["name"] + suffix)
        db.execute("INSERT INTO clients(id, name, created_at) VALUES(?, ?, ?)", (uid(), name, iso()))
    return {"name": name}


def save_note(db, client, body):
    note = body["note"]
    if not isinstance(note, str) or not note.strip() or len(note.strip()) > 5000:
        error(400, "Enter a note of up to 5,000 characters.")
    note, now = note.strip(), iso()
    if "noteId" not in body:
        db.execute("INSERT INTO client_notes(id, client_id, body, created_at) VALUES(?, ?, ?, ?)", (uid(), client, note, now))
        log(db, client, "Added a client note")
        return
    note_id = str(body["noteId"])
    existing = db.execute("""SELECT body, coalesce(updated_at, created_at) AS savedAt
        FROM client_notes WHERE id = ? AND client_id = ?""", (note_id, client)).fetchone()
    if not existing:
        error(404, "This client note could not be found.")
    count = db.execute("SELECT count(*) AS count FROM client_note_revisions WHERE note_id = ?", (note_id,)).fetchone()["count"]
    if type(body.get("revision")) is not int or body["revision"] != count:
        error(409, "This note has changed. Reload before editing it again.")
    if existing["body"] != note:
        db.execute("INSERT INTO client_note_revisions(note_id, revision, body, saved_at) VALUES(?, ?, ?, ?)",
                   (note_id, count + 1, existing["body"], existing["savedAt"]))
        db.execute("UPDATE client_notes SET body = ?, updated_at = ? WHERE id = ?", (note, now, note_id))
        log(db, client, "Edited a client note")


@router.patch("/clients")
def update_client(body: dict, db: DB, _: Owner):
    name = body.get("name")
    with transaction(db):
        client = client_id(db, name, allow_archived=True)
        if body.get("removeAccess") is True:
            db.execute("DELETE FROM accounts WHERE client_id = ?", (client,))
            db.execute("DELETE FROM invites WHERE client_id = ?", (client,))
            log(db, client, "Removed portal access")
        elif isinstance(contact := body.get("contact"), dict):
            db.execute("UPDATE clients SET contact_name = ?, contact_email = ?, phone = ?, company = ? WHERE id = ?",
                       (text(contact.get("name"), "contact name", required=False), email(contact.get("email"), required=False) or "",
                        text(contact.get("phone"), "phone number", required=False), text(contact.get("company"), "company", required=False), client))
            log(db, client, "Updated contact details")
        elif "note" in body:
            save_note(db, client, body)
        elif "newName" in body:
            next_name = text(body["newName"], "a client name")
            clash = db.execute("SELECT name FROM clients WHERE name = ? AND id != ?", (next_name, client)).fetchone()
            if clash:
                error(409, f"{clash['name']} already exists.")
            db.execute("UPDATE clients SET name = ? WHERE id = ?", (next_name, client))
            log(db, client, f"Renamed {name} to {next_name}")
        elif isinstance(deal := body.get("deal"), dict):
            fee = money(deal.get("fee"), "the project fee", required=False)
            currency = one_of(deal.get("currency") or "INR", CURRENCIES, "currency")
            start, end = day(deal.get("start"), "start date"), day(deal.get("end"), "completion date")
            if start and end and end < start:
                error(400, "The completion date must be on or after the start date.")
            db.execute("UPDATE clients SET fee = ?, currency = ?, start_date = ?, end_date = ? WHERE id = ?", (fee, currency, start, end, client))
            terms = "fee " + format_money(fee, currency) if fee is not None else "no fee"
            timeline = f"timeline {start or '?'} → {end or '?'}" if start or end else "no timeline"
            log(db, client, f"Updated project terms: {terms}, {timeline}")
        elif isinstance(archived := body.get("archived"), bool):
            db.execute("UPDATE clients SET archived = ? WHERE id = ?", (archived, client))
            if archived:
                db.execute("DELETE FROM sessions WHERE email IN (SELECT email FROM accounts WHERE client_id = ?)", (client,))
            log(db, client, ("Archived " if archived else "Restored ") + name)
        else:
            error()
    return {"ok": True}
