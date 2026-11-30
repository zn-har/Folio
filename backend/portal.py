from typing import Annotated
from urllib.parse import urlsplit

from fastapi import APIRouter, File, Form, Request, Response, UploadFile

from .auth import Account, Client, DB, Owner
from .core import WAITING_ON, error, find_request, https_url, iso, log, setting, transaction, uid
from .workspace import meeting_view, request_view

router = APIRouter(tags=["Client portal"])
MAX_UPLOAD = 5 * 1024 * 1024


@router.get("/portal")
def portal(request: Request, response: Response, db: DB, user: Account, client: str | None = None):
    if not user or (not client and user["role"] != "client"):
        error(403)
    if len(request.query_params.getlist("client")) > 1:
        error()
    client_id, name = user["clientId"], user["client"]
    if client:
        matches = db.execute("""SELECT id, name FROM clients WHERE lower(name) = lower(?)
            ORDER BY CASE WHEN name = ? THEN 0 ELSE 1 END LIMIT 2""", (client, client)).fetchall()
        match = matches[0] if matches else None
        if user["role"] == "client" and (not match or match["id"] != client_id):
            error(403)
        if not match or (len(matches) > 1 and match["name"] != client):
            error(404)
        client_id, name = match["id"], match["name"]
    response.headers["Cache-Control"] = "no-store"
    return {"client": name, "bookingUrl": setting(db, "bookingUrl"),
            "requests": [request_view(r) for r in db.execute(f"SELECT r.*, {WAITING_ON} FROM requests r WHERE client_id = ? ORDER BY created_at", (client_id,))],
            "meetings": [meeting_view(m) for m in db.execute("SELECT * FROM meetings WHERE client_id = ? ORDER BY starts_at", (client_id,))]}


def open_request(db, request_id, client):
    r = find_request(db, request_id)
    if not r or r["client_id"] != client or r["status"] == "done" or r["owner"] != "Client":
        error(409, "This request is no longer open")
    return r


@router.post("/portal")
def update_portal(body: dict, db: DB, client: Client):
    with transaction(db):
        r = open_request(db, body.get("id"), client)
        if body.get("action") == "agree":
            if r["booking"] or not r["due_date"] or r["agreed"]:
                error(409, "No date to agree.")
            if body.get("date") != r["due_date"]:
                error(409, "Please review the current due date before agreeing.")
            db.execute("""UPDATE requests SET agreed = 1, status = CASE WHEN status = 'requested' THEN 'agreed' ELSE status END
                WHERE id = ?""", (r["id"],))
            log(db, client, f"Client agreed to {r['due_date']} for {r['title']}")
        elif body.get("action") == "submit":
            if r["booking"]:
                error(409)
            link = https_url(body.get("link"))
            if not link or len(link) > 2000:
                error(400, "Enter an HTTPS deliverable link")
            if r["attachment_id"]:
                db.execute("DELETE FROM attachments WHERE id = ?", (r["attachment_id"],))
            db.execute("""UPDATE requests SET attachment_id = NULL, attachment_name = NULL, submission = ?, status = 'submitted',
                change_note = NULL, waiting_since = ?, follow_date = NULL WHERE id = ?""", (link, iso(), r["id"]))
            log(db, client, f"Client submitted {r['title']} for review")
        else:
            error()
    return {"ok": True}


@router.post("/upload", max_body_size=MAX_UPLOAD + 8192)
def upload(db: DB, client: Client, id: Annotated[str, Form()], file: Annotated[UploadFile, File()]):
    data = file.file.read(MAX_UPLOAD + 1)
    if not file.filename or not data or len(data) > MAX_UPLOAD:
        error(400, "Choose a file up to 5 MB")
    name, attachment_id = file.filename[:200], uid()
    with transaction(db):
        r = open_request(db, id, client)
        if r["booking"]:
            error(409, "This request is no longer open")
        db.execute("INSERT INTO attachments(id, bytes) VALUES(?, ?)", (attachment_id, data))
        if r["attachment_id"]:
            db.execute("DELETE FROM attachments WHERE id = ?", (r["attachment_id"],))
        db.execute("""UPDATE requests SET attachment_id = ?, attachment_name = ?, submission = NULL, status = 'submitted',
            change_note = NULL, waiting_since = ?, follow_date = NULL WHERE id = ?""", (attachment_id, name, iso(), id))
        log(db, client, f"Client uploaded {name} for {r['title']}")
    return {"ok": True}


@router.get("/attachment")
def attachment(request: Request, response: Response, db: DB, _: Owner, id: str | None = None):
    if id is None or len(request.query_params.getlist("id")) > 1:
        error()
    row = db.execute("SELECT bytes FROM attachments WHERE id = ?", (id,)).fetchone()
    if not row:
        error(404)
    return Response(row["bytes"], media_type="application/octet-stream",
                    headers={**dict(response.headers), "Content-Disposition": "attachment", "Cache-Control": "no-store"})


@router.put("/settings")
def update_settings(body: dict, db: DB, _: Owner):
    url = https_url(body.get("bookingUrl"))
    allowed = ("cal.com", "www.cal.com", "calendly.com", "www.calendly.com")
    if not url or urlsplit(url).hostname not in allowed or len(urlsplit(url).path) < 2:
        error(400, "Enter a full HTTPS Cal.com or Calendly scheduling link.")
    db.execute("""INSERT INTO settings(key, value) VALUES('bookingUrl', ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value""", (url,))
    return {"bookingUrl": url}
