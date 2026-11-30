import hashlib
import hmac
import math
import os
import re
import sqlite3
import time
from secrets import token_hex
from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response

from .core import connection, error, transaction

router = APIRouter(tags=["Accounts"])
DB = Annotated[sqlite3.Connection, Depends(connection)]
SESSION_MS = 7 * 86400000
COOKIE = "folio_session"


def now_ms():
    return time.time_ns() // 1000000


def token_hash(token):
    return hashlib.sha256(str(token).encode()).hexdigest()


def session_cookie(request, response, value):
    response.set_cookie(COOKIE, value, max_age=SESSION_MS // 1000, httponly=True,
                        samesite="strict", secure=request.url.scheme == "https")


def account(request: Request, response: Response, db: DB):
    cookie = request.cookies.get(COOKIE)
    if not cookie:
        return None
    digest, now = token_hash(cookie), now_ms()
    user = db.execute("""SELECT a.email, a.role, a.client_id AS clientId, c.name AS client, s.expires_at AS expiresAt
        FROM sessions s JOIN accounts a USING(email) LEFT JOIN clients c ON c.id = a.client_id
        WHERE s.hash = ? AND s.expires_at > ? AND (a.role = 'owner' OR c.archived = 0)""", (digest, now)).fetchone()
    if user and user["expiresAt"] - now < SESSION_MS / 2:
        db.execute("UPDATE sessions SET expires_at = ? WHERE hash = ?", (now + SESSION_MS, digest))
        session_cookie(request, response, cookie)
    return user


Account = Annotated[dict | None, Depends(account)]


def owner(user: Account):
    if not user or user["role"] != "owner":
        error(403)
    return user


def portal_client(user: Account):
    if not user or user["role"] != "client":
        error(403)
    return user["clientId"]


Owner = Annotated[dict, Depends(owner)]
Client = Annotated[str, Depends(portal_client)]


def throttle(db, key, maximum):
    now = now_ms()
    with transaction(db):
        db.execute("DELETE FROM login_attempts WHERE reset_at <= ?", (now,))
        row = db.execute("""INSERT INTO login_attempts(key, count, reset_at) VALUES(?, 1, ?)
            ON CONFLICT(key) DO UPDATE SET count = count + 1 RETURNING count, reset_at""",
            (key, now + 900000)).fetchone()
    if row["count"] > maximum:
        minutes = math.ceil((row["reset_at"] - now) / 60000)
        error(429, f"Too many attempts. Try again in {minutes} minutes.")


def derive(password, salt):
    return hashlib.scrypt(password.encode(), salt=salt.encode(), n=16384, r=8, p=1, dklen=64).hex()


@router.get("/auth")
def auth_status(response: Response, user: Account, db: DB):
    response.headers["Cache-Control"] = "no-store"
    return {"user": {key: user[key] for key in ("email", "role", "client")} if user else None,
            "setup": not db.execute("SELECT 1 FROM accounts WHERE role = 'owner'").fetchone()}


@router.post("/auth")
def authenticate(body: dict, request: Request, response: Response, db: DB):
    action = body.get("action")
    if action == "logout":
        cookie = request.cookies.get(COOKIE)
        if cookie:
            db.execute("DELETE FROM sessions WHERE hash = ?", (token_hash(cookie),))
        response.delete_cookie(COOKIE, httponly=True, samesite="strict", secure=request.url.scheme == "https")
        return {"ok": True}

    address = str(body.get("email") or "").strip().lower()
    password = body.get("password")
    username = action != "accept" and re.fullmatch(r"[a-z][a-z0-9_.-]{2,39}", address)
    if (not username and not re.fullmatch(r"\S+@\S+\.\S+", address)) or not isinstance(password, str) or len(password) > 256:
        error()
    throttle(db, "ip:" + (request.client.host if request.client else "unknown"), 30)
    throttle(db, "account:" + address, 10)

    if action == "login":
        user = db.execute("SELECT password FROM accounts WHERE email = ?", (address,)).fetchone()
        salt, _, expected = (user["password"] if user else "invalid:").partition(":")
        if not hmac.compare_digest(derive(password, salt), expected) or not user:
            error(401, "Incorrect email or password")
        stored = user["password"]
        db.execute("DELETE FROM login_attempts WHERE key = ?", ("account:" + address,))
    elif action in ("setup", "accept"):
        if action == "setup":
            key = os.getenv("FOLIO_SETUP_KEY")
            if not key and os.getenv("FOLIO_ENV") != "development":
                error(403, "Set FOLIO_SETUP_KEY on the server to create the freelancer account")
            if key and not hmac.compare_digest(str(body.get("setupKey") or "").encode(), key.encode()):
                error(403, "Incorrect setup key")
        if len(password) < 12:
            error(400, "Use at least 12 characters")
        salt = token_hex(16)
        stored = salt + ":" + derive(password, salt)
    else:
        error()

    now, session = now_ms(), token_hex(32)
    with transaction(db):
        if action != "login":
            if db.execute("SELECT 1 FROM accounts WHERE email = ?", (address,)).fetchone():
                error(409, "An account with this email already exists")
            if action == "setup":
                if db.execute("SELECT 1 FROM accounts WHERE role = 'owner'").fetchone():
                    error(403, "Freelancer account already exists")
                db.execute("INSERT INTO accounts(email, password, role) VALUES(?, ?, 'owner')", (address, stored))
            else:
                digest = token_hash(body.get("token"))
                invite = db.execute("""SELECT i.client_id FROM invites i JOIN clients c ON c.id = i.client_id
                    WHERE i.hash = ? AND i.email = ? AND i.expires_at > ? AND c.archived = 0""",
                    (digest, address, now)).fetchone()
                if not invite:
                    error(403, "Check the invitation and invited email")
                db.execute("DELETE FROM invites WHERE hash = ?", (digest,))
                db.execute("INSERT INTO accounts(email, password, role, client_id) VALUES(?, ?, 'client', ?)",
                           (address, stored, invite["client_id"]))
        current = db.execute("""SELECT a.password FROM accounts a LEFT JOIN clients c ON c.id = a.client_id
            WHERE a.email = ? AND (a.role = 'owner' OR c.archived = 0)""", (address,)).fetchone()
        if not current or current["password"] != stored:
            error(401, "Portal access is unavailable.")
        db.execute("DELETE FROM sessions WHERE expires_at <= ?", (now,))
        db.execute("DELETE FROM invites WHERE expires_at <= ?", (now,))
        db.execute("INSERT INTO sessions(hash, email, expires_at) VALUES(?, ?, ?)",
                   (token_hash(session), address, now + SESSION_MS))
    session_cookie(request, response, session)
    return {"ok": True}
