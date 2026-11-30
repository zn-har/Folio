"""Proposals and quotes: draft, send a link, and onboard the client when they accept.

A proposal is frozen once sent. Accepting it turns the quote into real work in one
transaction: the client (new or existing), project terms, payment plan, tasks for each
deliverable, and a portal invitation for the client contact.
"""
import json
import os
from datetime import date as CalendarDate, datetime, timedelta
from secrets import token_hex
from urllib.parse import urlencode
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Request

from .auth import DB, Account, Owner, now_ms, throttle, token_hash
from .core import (CURRENCIES, day, email, error, format_date, format_money, iso, log, money, one_of, text,
                   transaction, uid)
from . import integrations
from .integrations import email_configured

router = APIRouter(tags=["Proposals"])
MAX_ITEMS, MAX_PHASES = 30, 8


def today():
    zone = os.getenv("FOLIO_TIMEZONE")
    return datetime.now(ZoneInfo(zone) if zone else None).date().isoformat()


def long_text(value, label, max_length):
    value = str(value if value is not None else "").replace("\r\n", "\n").strip()
    if len(value) > max_length:
        error(400, f"Keep {label} under {max_length:,} characters.")
    return value


def parse_items(raw):
    if not isinstance(raw, list) or not raw:
        error(400, "Add at least one line item.")
    if len(raw) > MAX_ITEMS:
        error(400, f"Keep it to {MAX_ITEMS} line items.")
    items = []
    for index, item in enumerate(raw, 1):
        if not isinstance(item, dict):
            error()
        items.append({
            "title": text(item.get("title"), f"a name for line {index}"),
            "detail": long_text(item.get("detail"), f"the details for line {index}", 500),
            "amount": money(item.get("amount"), f"the price for line {index}", required=False),
            "due": day(item.get("due"), f"due date for line {index}") or "",
            "task": item.get("task") is not False,
        })
    return items


def parse_schedule(raw, total):
    if not isinstance(raw, list):
        error()
    if len(raw) > MAX_PHASES:
        error(400, f"Keep the payment schedule to {MAX_PHASES} payments.")
    schedule = []
    for index, phase in enumerate(raw, 1):
        if not isinstance(phase, dict):
            error()
        amount = money(phase.get("amount"), f"the amount for payment {index}")
        if not amount:
            error(400, f"Payment {index} must be more than zero.")
        on_accept = phase.get("onAccept") is True
        schedule.append({
            "label": text(phase.get("label"), f"a name for payment {index}", max_length=60),
            "amount": amount,
            "onAccept": on_accept,
            "due": "" if on_accept else day(phase.get("due"), f"due date for payment {index}") or "",
            "milestone": text(phase.get("milestone"), f"when payment {index} is due", required=False),
        })
    if schedule and sum(p["amount"] for p in schedule) != total:
        error(400, "The payment schedule must add up to the total.")
    return schedule


def proposal_details(db, body, current=None):
    """Validate a full draft. Returns the column values to store."""
    kind = one_of(body.get("kind") or "proposal", ("proposal", "quote"), "type")
    title = text(body.get("title"), "a title")
    sender = text(body.get("sender"), "your name or business name")
    new_client = body.get("newClient")
    if new_client:
        prospect, client = text(new_client, "the new client's name"), None
        clash = db.execute("SELECT name FROM clients WHERE name = ?", (prospect,)).fetchone()
        if clash:
            error(409, f"{clash['name']} is already a client. Choose them from the client list instead.")
    else:
        row = db.execute("SELECT id, archived FROM clients WHERE name = ?", (str(body.get("client") or ""),)).fetchone()
        if not row:
            error(400, "Choose a client or enter a new client name.")
        prospect, client = None, row["id"]
    contact_email = email(body.get("contactEmail"), required=False) or ""
    currency = one_of(body.get("currency") or "INR", CURRENCIES, "currency")
    items = parse_items(body.get("items"))
    total = sum(item["amount"] or 0 for item in items)
    schedule = parse_schedule(body.get("schedule") or [], total)
    start, end = day(body.get("start"), "start date"), day(body.get("end"), "completion date")
    if start and end and end < start:
        error(400, "The completion date must be on or after the start date.")
    valid_until = day(body.get("validUntil"), "expiry date")
    return {
        "kind": kind, "title": title, "sender": sender, "client_id": client, "prospect": prospect,
        "contact_name": text(body.get("contactName"), "contact name", required=False),
        "contact_email": contact_email,
        "company": text(body.get("company"), "company", required=False),
        "intro": long_text(body.get("intro"), "the introduction", 5000),
        "terms": long_text(body.get("terms"), "the terms", 3000),
        "currency": currency, "items": json.dumps(items), "schedule": json.dumps(schedule),
        "start_date": start, "end_date": end, "valid_until": valid_until,
    }


def find(db, proposal_id):
    row = db.execute("SELECT * FROM proposals WHERE id = ?", (str(proposal_id or ""),)).fetchone()
    if not row:
        error(404, "This proposal no longer exists.")
    return row


def total_of(p):
    return sum(item["amount"] or 0 for item in json.loads(p["items"]))


def check_currency(db, p):
    """An existing client keeps one currency once money has been recorded against them."""
    if not p["client_id"]:
        return
    c = db.execute("""SELECT c.name, c.currency, c.fee, EXISTS(SELECT 1 FROM payments WHERE client_id = c.id) AS paid
        FROM clients c WHERE c.id = ?""", (p["client_id"],)).fetchone()
    if c["currency"] != p["currency"] and (c["fee"] is not None or c["paid"]):
        error(409, f"{c['name']} is billed in {c['currency']}. Use {c['currency']} for this {p['kind']}.")


def proposal_url(request, token):
    return str(request.base_url) + "#proposal=" + token


def view(p, client_names):
    items, schedule = json.loads(p["items"]), json.loads(p["schedule"])
    return {
        "id": p["id"], "kind": p["kind"], "title": p["title"], "sender": p["sender"],
        "client": client_names.get(p["client_id"], "") if p["client_id"] else p["prospect"],
        "newClient": not p["client_id"], "contactName": p["contact_name"], "contactEmail": p["contact_email"],
        "company": p["company"], "intro": p["intro"], "terms": p["terms"], "currency": p["currency"],
        "items": items, "schedule": schedule, "total": sum(i["amount"] or 0 for i in items),
        "start": p["start_date"] or "", "end": p["end_date"] or "", "validUntil": p["valid_until"] or "",
        "follow": p["follow_date"] or "", "status": p["status"], "sentAt": p["sent_at"] or "",
        "viewedAt": p["viewed_at"] or "", "respondedAt": p["responded_at"] or "",
        "acceptedName": p["accepted_name"] or "", "declineReason": p["decline_reason"] or "",
        "createdAt": p["created_at"], "updatedAt": p["updated_at"],
    }


def owner_list(db):
    names = {c["id"]: c["name"] for c in db.execute("SELECT id, name FROM clients")}
    rows = db.execute("SELECT * FROM proposals ORDER BY created_at DESC").fetchall()
    return [{**view(p, names), "token": p["token"]} for p in rows]


@router.post("/proposals")
def create_proposal(body: dict, request: Request, db: DB, _: Owner):
    proposal_id, token, now = uid(), token_hex(24), iso()
    with transaction(db):
        values = proposal_details(db, body)
        columns = ", ".join(values)
        db.execute(f"INSERT INTO proposals(id, token, {columns}, created_at, updated_at) VALUES(?, ?, {', '.join('?' for _ in values)}, ?, ?)",
                   (proposal_id, token, *values.values(), now, now))
        if values["client_id"]:
            log(db, values["client_id"], f"Drafted {values['kind']} {values['title']}")
    return {"id": proposal_id}


def send(db, p):
    if p["status"] != "draft":
        error(409, "This proposal has already been sent.")
    if p["valid_until"] and p["valid_until"] < today():
        error(400, "Choose an expiry date in the future before sending.")
    check_currency(db, p)
    if p["prospect"] and db.execute("SELECT 1 FROM clients WHERE name = ?", (p["prospect"],)).fetchone():
        error(409, f"{p['prospect']} is now an existing client. Edit the draft and choose them from the client list.")
    now = iso()
    follow = (CalendarDate.fromisoformat(today()) + timedelta(days=3)).isoformat()
    db.execute("UPDATE proposals SET status = 'sent', sent_at = ?, updated_at = ?, follow_date = ? WHERE id = ?",
               (now, now, follow, p["id"]))
    if p["client_id"]:
        log(db, p["client_id"], f"Sent {p['kind']} {p['title']} · {format_money(total_of(p), p['currency'])}")


@router.patch("/proposals/{proposal_id}")
def update_proposal(proposal_id: str, body: dict, request: Request, db: DB, _: Owner):
    action, emailed = body.get("action"), False
    with transaction(db):
        p = find(db, proposal_id)
        if action == "edit":
            if p["status"] != "draft":
                error(409, "Sent proposals can't be edited. Withdraw it and send a new copy instead.")
            values = proposal_details(db, body)
            assignments = ", ".join(f"{key} = ?" for key in values)
            db.execute(f"UPDATE proposals SET {assignments}, updated_at = ? WHERE id = ?", (*values.values(), iso(), p["id"]))
        elif action == "send":
            send(db, p)
        elif action == "follow":
            if p["status"] != "sent":
                error(409, "Only proposals waiting on a reply have follow-ups.")
            db.execute("UPDATE proposals SET follow_date = ? WHERE id = ?", (day(body.get("follow"), "follow-up date"), p["id"]))
            if p["client_id"]:
                log(db, p["client_id"], f"Followed up on {p['kind']} {p['title']}")
        elif action == "withdraw":
            if p["status"] != "sent":
                error(409, "Only sent proposals can be withdrawn.")
            db.execute("UPDATE proposals SET status = 'withdrawn', follow_date = NULL, responded_at = ?, updated_at = ? WHERE id = ?",
                       (iso(), iso(), p["id"]))
            if p["client_id"]:
                log(db, p["client_id"], f"Withdrew {p['kind']} {p['title']}")
        elif action != "email":
            error()
    # Email goes out after the status change is committed, so a failed delivery never loses the send.
    if action in ("send", "email") and body.get("email"):
        p = find(db, proposal_id)
        if p["status"] != "sent":
            error(409, "Only sent proposals can be emailed.")
        if not email_configured():
            error(503, "Email is not set up. Copy the link to share it instead.")
        if not p["contact_email"]:
            error(400, "Add the client's email address to send it by email.")
        emailed = deliver(p, request)
    return {"ok": True, "emailed": emailed}


def deliver(p, request):
    kind = "quote" if p["kind"] == "quote" else "proposal"
    lines = [f"Hi{(' ' + p['contact_name']) if p['contact_name'] else ''},", "",
             f"{p['sender']} has sent you a {kind}: {p['title']}.",
             "Open this link to review and accept it:", proposal_url(request, p["token"])]
    if p["valid_until"]:
        lines.append(f"\nIt is valid until {format_date(p['valid_until'])}.")
    if not integrations.send_email(p["contact_email"], f"{p['sender']} · {p['title']}", "\n".join(lines), f"proposal-{p['id']}-{now_ms() // 60000}"):
        error(502, "Email delivery failed. The proposal is still sent, so copy the link to share it.")
    return True


@router.delete("/proposals/{proposal_id}")
def delete_proposal(proposal_id: str, db: DB, _: Owner):
    with transaction(db):
        p = find(db, proposal_id)
        if p["status"] != "draft":
            error(409, "Only drafts can be deleted. Withdraw a sent proposal instead.")
        db.execute("DELETE FROM proposals WHERE id = ?", (p["id"],))
    return {"ok": True}


# Public side: anyone holding the link. Drafts and withdrawn proposals don't exist here.

def by_token(db, token, owner=False):
    token = str(token or "")
    hidden = () if owner else ("draft", "withdrawn")
    p = db.execute(f"SELECT * FROM proposals WHERE token = ? AND status NOT IN ({', '.join('?' * len(hidden)) or \"''\"})",
                   (token, *hidden)).fetchone() if len(token) == 48 else None
    if not p:
        error(404, "This proposal is no longer available.")
    return p


def public_view(db, p, preview=False):
    names = {p["client_id"]: db.execute("SELECT name FROM clients WHERE id = ?", (p["client_id"],)).fetchone()["name"]} if p["client_id"] else {}
    full = view(p, names)
    shown = ("kind", "title", "sender", "client", "contactName", "company", "intro", "terms", "currency", "items",
             "schedule", "total", "start", "end", "validUntil", "status", "sentAt", "respondedAt", "acceptedName")
    result = {key: full[key] for key in shown}
    result["expired"] = p["status"] == "sent" and bool(p["valid_until"]) and p["valid_until"] < today()
    result["preview"] = preview
    return result


@router.get("/proposal")
def read_proposal(request: Request, db: DB, user: Account, token: str | None = None):
    throttle(db, "proposal:" + (request.client.host if request.client else "unknown"), 120)
    preview = bool(user and user["role"] == "owner")
    p = by_token(db, token, owner=preview)
    if not preview and p["status"] == "sent" and not p["viewed_at"]:
        db.execute("UPDATE proposals SET viewed_at = ? WHERE id = ? AND viewed_at IS NULL", (iso(), p["id"]))
        if p["client_id"]:
            log(db, p["client_id"], f"Client opened {p['kind']} {p['title']}")
    return public_view(db, p, preview)


def onboard(db, p, accepted_on):
    """Turn an accepted proposal into a client, terms, payment plan and tasks. Returns the client id."""
    items, schedule, total = json.loads(p["items"]), json.loads(p["schedule"]), total_of(p)
    if p["client_id"]:
        client = p["client_id"]
        c = db.execute("SELECT * FROM clients WHERE id = ?", (client,)).fetchone()
        if c["archived"]:
            db.execute("UPDATE clients SET archived = 0 WHERE id = ?", (client,))
            log(db, client, "Restored " + c["name"])
        check_currency(db, p)
        end = max(filter(None, (c["end_date"], p["end_date"])), default=None)
        db.execute("""UPDATE clients SET fee = ?, currency = ?, start_date = coalesce(start_date, ?), end_date = ?,
            contact_name = CASE WHEN contact_name = '' THEN ? ELSE contact_name END,
            contact_email = CASE WHEN contact_email = '' THEN ? ELSE contact_email END,
            company = CASE WHEN company = '' THEN ? ELSE company END WHERE id = ?""",
            ((c["fee"] or 0) + total if total or c["fee"] is not None else None, p["currency"], p["start_date"], end,
             p["contact_name"], p["contact_email"], p["company"], client))
    else:
        if db.execute("SELECT 1 FROM clients WHERE name = ?", (p["prospect"],)).fetchone():
            error(409, f"This proposal can't be accepted online right now. Please contact {p['sender']}.")
        client = uid()
        db.execute("""INSERT INTO clients(id, name, created_at, contact_name, contact_email, company, fee, currency, start_date, end_date)
            VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""", (client, p["prospect"], p["created_at"], p["contact_name"], p["contact_email"],
            p["company"], total or None, p["currency"], p["start_date"], p["end_date"]))
        db.execute("UPDATE proposals SET client_id = ?, prospect = NULL WHERE id = ?", (client, p["id"]))
        log(db, client, f"Sent {p['kind']} {p['title']} · {format_money(total, p['currency'])}", p["sent_at"])
    position = db.execute("SELECT coalesce(max(position), -1) + 1 AS next FROM payments WHERE client_id = ?", (client,)).fetchone()["next"]
    now = iso()
    for offset, phase in enumerate(schedule):
        db.execute("""INSERT INTO payments(id, client_id, label, amount, due_date, milestone, position, created_at)
            VALUES(?, ?, ?, ?, ?, ?, ?, ?)""", (uid(), client, phase["label"], phase["amount"],
            accepted_on if phase["onAccept"] else phase["due"] or None, phase["milestone"] or None, position + offset, now))
    for item in items:
        if item["task"]:
            db.execute("""INSERT INTO requests(id, client_id, title, task_for, due_date, agreed, booking, created_at, status, waiting_since)
                VALUES(?, ?, ?, 'You', ?, 0, 0, ?, 'requested', ?)""", (uid(), client, item["title"], item["due"] or p["end_date"], now, now))
    return client


def invite_contact(db, p, client):
    """Create a portal invitation for the contact email, unless they already have an account."""
    address = p["contact_email"]
    if not address or db.execute("SELECT 1 FROM accounts WHERE email = ?", (address,)).fetchone():
        return None
    token = token_hex(32)
    db.execute("""INSERT INTO invites(hash, email, client_id, expires_at) VALUES(?, ?, ?, ?)
        ON CONFLICT(email) DO UPDATE SET hash = excluded.hash, client_id = excluded.client_id, expires_at = excluded.expires_at""",
        (token_hash(token), address, client, now_ms() + 7 * 86400000))
    return token


def notify_owner(subject, message, key):
    owner = os.getenv("FOLIO_OWNER_EMAIL")
    if owner and email_configured():
        integrations.send_email(owner, subject, message, key)


@router.post("/proposal")
def respond(body: dict, request: Request, db: DB, user: Account):
    throttle(db, "proposal-reply:" + (request.client.host if request.client else "unknown"), 20)
    if user and user["role"] == "owner":
        error(403, "You're signed in as the freelancer. Open the link in a private window to test it as a client.")
    action = body.get("action")
    invite, has_account = None, False
    with transaction(db):
        p = by_token(db, body.get("token"))
        if p["status"] != "sent":
            error(409, f"This {p['kind']} has already been {p['status']}.")
        if body.get("version") != p["sent_at"]:
            error(409, f"This {p['kind']} has changed. Reload to review the latest version.")
        if p["valid_until"] and p["valid_until"] < today():
            error(409, f"This {p['kind']} expired on {format_date(p['valid_until'])}. Ask {p['sender']} for an updated one.")
        now, label = iso(), f"{p['kind']} {p['title']}"
        if action == "accept":
            name = text(body.get("name"), "your full name")
            if body.get("agree") is not True:
                error(400, "Tick the box to confirm you accept the terms.")
            client = onboard(db, p, today())
            db.execute("""UPDATE proposals SET status = 'accepted', responded_at = ?, accepted_name = ?, accepted_ip = ?,
                follow_date = NULL, updated_at = ? WHERE id = ?""", (now, name, request.client.host if request.client else "", now, p["id"]))
            log(db, client, f"{name} accepted {label} · {format_money(total_of(p), p['currency'])}")
            invite = invite_contact(db, p, client)
            has_account = bool(p["contact_email"]) and not invite
            subject, message = f"Accepted · {p['title']}", f"{name} accepted {label}. The client, payment plan and tasks are ready in Folio."
        elif action == "decline":
            reason = text(body.get("reason"), "a reason", max_length=500, required=False)
            db.execute("""UPDATE proposals SET status = 'declined', responded_at = ?, decline_reason = ?, follow_date = NULL,
                updated_at = ? WHERE id = ?""", (now, reason or None, now, p["id"]))
            if p["client_id"]:
                log(db, p["client_id"], f"Client declined {label}" + (f" · {reason}" if reason else ""))
            subject, message = f"Declined · {p['title']}", f"The client declined {label}." + (f"\nReason: {reason}" if reason else "")
        else:
            error()
    notify_owner(subject, message, f"proposal-{action}-{p['id']}")
    # Email the invitation too, so onboarding survives the client closing the tab.
    if invite and email_configured():
        url = str(request.base_url) + "#" + urlencode({"invite": invite, "email": p["contact_email"]})
        integrations.send_email(p["contact_email"], f"Set up your {p['sender']} client portal",
            f"Thanks for accepting {p['title']}.

Set a password for your client portal here:
{url}

The link works for 7 days.",
            "invite-" + token_hash(invite))
    return {"ok": True, "invite": invite, "email": p["contact_email"] if invite else "", "hasAccount": has_account}
