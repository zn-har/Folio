import asyncio
import hashlib
import hmac
import json
import logging
import os
import time
from contextlib import closing
from datetime import datetime, timezone
from secrets import token_hex
from urllib.parse import quote
from zoneinfo import ZoneInfo

import httpx
from fastapi import APIRouter, Request
from starlette.concurrency import run_in_threadpool

from .auth import DB, Owner, now_ms, token_hash
from .core import WAITING_ON, client_id, db_connection, email, error, find_request, format_date, format_money, instant, iso, log, transaction, uid

router = APIRouter(tags=["Integrations"])
logger = logging.getLogger(__name__)


def email_configured():
    return bool(os.getenv("RESEND_API_KEY") and os.getenv("FOLIO_FROM_EMAIL"))


def send_email(to, subject, text, key):
    try:
        result = httpx.post("https://api.resend.com/emails", timeout=15,
                            headers={"Authorization": "Bearer " + os.environ["RESEND_API_KEY"], "Idempotency-Key": key},
                            json={"from": os.environ["FOLIO_FROM_EMAIL"], "to": [to], "subject": subject, "text": text})
        return result.is_success
    except httpx.HTTPError:
        return False


@router.post("/invite")
def create_invite(body: dict, db: DB, _: Owner):
    address, token = email(body.get("email")), token_hex(32)
    with transaction(db):
        client = client_id(db, body.get("client"))
        if db.execute("SELECT 1 FROM accounts WHERE email = ?", (address,)).fetchone():
            error(409, "Email already registered")
        db.execute("""INSERT INTO invites(hash, email, client_id, expires_at) VALUES(?, ?, ?, ?)
            ON CONFLICT(email) DO UPDATE SET hash = excluded.hash, client_id = excluded.client_id, expires_at = excluded.expires_at""",
            (token_hash(token), address, client, now_ms() + 7 * 86400000))
    return {"token": token, "canEmail": email_configured()}


@router.post("/invite/email")
def email_invite(body: dict, request: Request, db: DB, _: Owner):
    if not email_configured():
        error(503, "Invite email is unavailable. Copy the link to share it.")
    token = str(body.get("token") or "")
    digest = token_hash(token)
    invite = db.execute("""SELECT i.email, c.name FROM invites i JOIN clients c ON c.id = i.client_id
        WHERE i.hash = ? AND i.expires_at > ? AND c.archived = 0""", (digest, now_ms())).fetchone()
    if not invite:
        error(404, "Create a fresh invitation.")
    url = str(request.base_url) + "#invite=" + quote(token, safe="")
    if not send_email(invite["email"], "Your Folio portal invitation",
                      f"You have been invited to the {invite['name']} portal. Open this link to create your account:\n{url}", "invite-" + digest):
        error(502, "Email delivery failed. Try again or copy the link.")
    return {"ok": True}


def apply_booking(provider_ids, request_id, timestamp, title, start, canceled, reason):
    try:
        event_time = datetime.fromisoformat(str(timestamp)).astimezone(timezone.utc)
        millis = int(event_time.timestamp() * 1000)
    except (ValueError, OverflowError, OSError):
        return {"ignored": True}
    ids = [str(value) for value in provider_ids if value]
    with closing(db_connection()) as db, transaction(db):
        placeholders = ",".join("?" for _ in ids)
        meeting = db.execute(f"SELECT * FROM meetings WHERE provider_id IN ({placeholders})", ids).fetchone()
        r = find_request(db, meeting["request_id"] if meeting and meeting["request_id"] else request_id)
        if not r or not r["booking"] or millis <= ((meeting["provider_ts"] or 0) if meeting else 0):
            return {"ignored": True}
        before = meeting["starts_at"] if meeting else None
        when = instant(start or before, "event start", status=422)
        name = str(title or r["title"])
        if meeting:
            db.execute("UPDATE meetings SET title = ?, starts_at = ?, provider_id = ?, provider_ts = ?, canceled = ? WHERE id = ?",
                       (name, when, ids[0], millis, canceled, meeting["id"]))
        else:
            db.execute("""INSERT INTO meetings(id, client_id, request_id, title, starts_at, canceled, provider_id, provider_ts)
                VALUES(?, ?, ?, ?, ?, ?, ?, ?)""", (uid(), r["client_id"], r["id"], name, when, canceled, ids[0], millis))
        at = iso(event_time)
        db.execute("UPDATE requests SET status = ?, waiting_since = ? WHERE id = ?", ("requested" if canceled else "done", at, r["id"]))
        change = "Canceled" if canceled else "Rescheduled" if before else "Booked"
        message = f"{change} {name}" + (f" from {before}" if before and before != when else "") + f" · {when}"
        log(db, r["client_id"], message + (f" · {reason}" if reason else ""), at)
    return {"ok": True}


def signed_payload(raw, secret, signature, prefix=b""):
    expected = hmac.new(secret.encode(), prefix + raw, "sha256").hexdigest()
    if not hmac.compare_digest(expected.encode(), signature.lower().encode()):
        error(401)
    try:
        body = json.loads(raw)
    except (ValueError, UnicodeError):
        error()
    if not isinstance(body, dict):
        error()
    return body


@router.post("/webhooks/cal")
async def cal_webhook(request: Request):
    secret = os.getenv("CAL_WEBHOOK_SECRET")
    if not secret:
        error(503)
    body = signed_payload(await request.body(), secret, request.headers.get("x-cal-signature-256", ""))
    kind, payload = body.get("triggerEvent"), body.get("payload") or {}
    if kind not in ("BOOKING_CREATED", "BOOKING_RESCHEDULED", "BOOKING_CANCELLED") or not payload.get("uid"):
        return {"ignored": True}
    return await run_in_threadpool(apply_booking, [payload["uid"], payload.get("rescheduleUid")],
        (payload.get("metadata") or {}).get("folioRequest"), body.get("createdAt"), payload.get("title"), payload.get("startTime"),
        kind == "BOOKING_CANCELLED", payload.get("rescheduleReason") or payload.get("cancellationReason"))


@router.post("/webhooks/calendly")
async def calendly_webhook(request: Request):
    secret = os.getenv("CALENDLY_WEBHOOK_SECRET")
    if not secret:
        error(503)
    signature = dict(part.strip().split("=", 1) for part in request.headers.get("calendly-webhook-signature", "").split(",") if "=" in part)
    timestamp = signature.get("t", "")
    if not timestamp.isascii() or not timestamp.isdecimal() or len(timestamp) > 16 or abs(time.time() - int(timestamp)) > 180:
        error(401)
    body = signed_payload(await request.body(), secret, signature.get("v1", ""), (timestamp + ".").encode())
    kind, payload = body.get("event"), body.get("payload") or {}
    canceled = kind == "invitee.canceled"
    if kind not in ("invitee.created", "invitee.canceled") or not payload.get("uri") or (canceled and payload.get("rescheduled")):
        return {"ignored": True}
    event = payload.get("scheduled_event") or {}
    return await run_in_threadpool(apply_booking, [payload["uri"], payload.get("old_invitee")],
        (payload.get("tracking") or {}).get("utm_content"), payload.get("updated_at") or body.get("created_at"), event.get("name"),
        event.get("start_time"), canceled, (payload.get("cancellation") or {}).get("reason"))


def remind_payments(db, today, recipient, send=send_email):
    if not recipient:
        return
    payments = db.execute("""SELECT p.*, c.name, c.currency FROM payments p JOIN clients c ON c.id = p.client_id
        WHERE c.archived = 0 AND p.paid_on IS NULL AND p.due_date <= ?
        AND (p.last_reminded_on IS NULL OR p.last_reminded_on <= date(?, '-3 days'))""", (today, today)).fetchall()
    for p in payments:
        due = p["due_date"]
        label = "Payment due today" if due == today else "Payment overdue"
        key = f"payment/{p['id']}/{due}/{today}"
        subject = f"{label} · {p['name']}"
        message = f"{p['name']} · {p['label']} · {format_money(p['amount'], p['currency'])}\nDue {format_date(due)}"
        if send(recipient, subject, message, key):
            db.execute("UPDATE payments SET last_reminded_on = ? WHERE id = ? AND due_date = ? AND paid_on IS NULL", (today, p["id"], due))


def remind_proposals(db, today, recipient, send=None):
    if not recipient:
        return
    send = send or send_email
    rows = db.execute("""SELECT p.*, coalesce(c.name, p.prospect) AS client FROM proposals p LEFT JOIN clients c ON c.id = p.client_id
        WHERE p.status = 'sent' AND p.follow_date <= ?""", (today,)).fetchall()
    for p in rows:
        key = hashlib.sha256(f"proposal-follow/{p['id']}/{p['follow_date']}".encode()).hexdigest()
        if not db.execute("INSERT INTO reminders(id, sent_at) VALUES(?, ?) ON CONFLICT DO NOTHING", (key, iso())).rowcount:
            continue
        seen = "Opened " + format_date(p["viewed_at"][:10]) if p["viewed_at"] else "Not opened yet"
        message = f"{p['client']} — {p['title']}\nSent {format_date(p['sent_at'][:10])} · {seen}"
        if not send(recipient, f"Follow up · {p['title']}", message, key):
            db.execute("DELETE FROM reminders WHERE id = ?", (key,))


def deliver_reminders():
    zone = os.getenv("FOLIO_TIMEZONE")
    today = datetime.now(ZoneInfo(zone) if zone else None).date().isoformat()
    owner = os.getenv("FOLIO_OWNER_EMAIL")
    with closing(db_connection()) as db:
        remind_payments(db, today, owner)
        remind_proposals(db, today, owner)
        rows = db.execute(f"""SELECT r.*, c.name AS client, {WAITING_ON}
            FROM requests r JOIN clients c ON c.id = r.client_id
            WHERE r.status <> 'done' AND c.archived = 0""").fetchall()
        for r in rows:
            due, follow, waiting = r["due_date"], r["follow_date"], r["owner"]
            due_now, follow_now = due and due <= today, follow and follow <= today
            recipients = []
            if owner and (follow_now or (waiting == "You" and due_now)):
                recipients.append((owner, follow or due, "Follow up"))
            if waiting == "Client" and due_now and r["agreed"] and r["reminder_email"]:
                recipients.append((r["reminder_email"], due, "Request due"))
            for recipient, day, label in recipients:
                raw = json.dumps([r["id"], recipient, day, label], ensure_ascii=False, separators=(",", ":"))
                key = hashlib.sha256(raw.encode()).hexdigest()
                if not db.execute("INSERT INTO reminders(id, sent_at) VALUES(?, ?) ON CONFLICT DO NOTHING", (key, iso())).rowcount:
                    continue
                due_label = ("Agreed due date " if r["agreed"] else "Due ") + format_date(due) if due else "No due date"
                message = f"{r['client']} — {r['title']}\nWaiting on: {waiting}\n{due_label}"
                if not send_email(recipient, f"{label} · {r['title']}", message, key):
                    db.execute("DELETE FROM reminders WHERE id = ?", (key,))


async def reminder_loop(stop):
    while not stop.is_set():
        try:
            await asyncio.wait_for(stop.wait(), timeout=60)
            break
        except TimeoutError:
            pass
        try:
            await run_in_threadpool(deliver_reminders)
        except Exception:
            logger.exception("Folio reminder check failed and will retry")
