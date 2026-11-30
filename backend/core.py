import os
import re
import sqlite3
from contextlib import closing, contextmanager
from datetime import date as CalendarDate, datetime, timezone
from pathlib import Path
from urllib.parse import quote, urlsplit, urlunsplit
from uuid import uuid4

from fastapi import HTTPException

ROOT = Path(__file__).resolve().parents[1]
MIGRATIONS = sorted(Path(__file__).with_name("migrations").glob("*.sql"))
WAITING_ON = "CASE WHEN r.status = 'submitted' THEN 'You' ELSE r.task_for END AS owner"
CURRENCIES = ("INR", "USD", "EUR", "GBP", "AED", "AUD", "CAD", "SGD")


def db_connection():
    path = Path(os.getenv("FOLIO_DB_PATH") or ".data/folio.db")
    path.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(path, isolation_level=None, check_same_thread=False)
    db.row_factory = lambda cursor, row: dict(zip((col[0] for col in cursor.description), row))
    db.execute("PRAGMA foreign_keys = ON")
    db.execute("PRAGMA busy_timeout = 5000")
    return db


@contextmanager
def transaction(db):
    db.execute("BEGIN IMMEDIATE")
    try:
        yield
    except BaseException:
        db.rollback()
        raise
    else:
        db.commit()


def initialize():
    with closing(db_connection()) as db:
        db.execute("PRAGMA journal_mode = WAL")
        with transaction(db):
            version = db.execute("PRAGMA user_version").fetchone()["user_version"]
            if version > len(MIGRATIONS):
                raise RuntimeError(f"Unsupported Folio database version {version}")
            for index, migration in enumerate(MIGRATIONS[version:], version + 1):
                for statement in migration.read_text(encoding="utf-8").split(";"):
                    if statement.strip():
                        db.execute(statement)
                db.execute(f"PRAGMA user_version = {index}")


def connection():
    with closing(db_connection()) as db:
        yield db


def error(status=400, message=None):
    raise HTTPException(status, message)


def uid():
    return str(uuid4())


def iso(value=None):
    return (value or datetime.now(timezone.utc)).astimezone(timezone.utc).isoformat(
        timespec="milliseconds"
    ).replace("+00:00", "Z")


def utc(value):
    return value[:16].replace("T", " ") + " UTC"


def text(value, label, *, max_length=120, required=True):
    value = " ".join(str(value if value is not None else "").split())
    if required and not value:
        error(400, f"Enter {label}.")
    if len(value) > max_length:
        error(400, f"Keep {label} under {max_length} characters.")
    return value


def day(value, label, *, required=False):
    if not value:
        if required:
            error(400, f"Enter {label}.")
        return None
    try:
        if isinstance(value, str) and re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
            return CalendarDate.fromisoformat(value).isoformat()
    except ValueError:
        pass
    error(400, f"Enter a valid {label}.")


def instant(value, label, *, future=False, status=400):
    try:
        parsed = datetime.fromisoformat(str(value)).astimezone(timezone.utc)
    except (ValueError, OverflowError):
        error(status, "Scheduled event start time missing" if status == 422 else f"Enter a valid {label}.")
    if future and parsed <= datetime.now(timezone.utc):
        error(400, f"Choose a future {label}.")
    return iso(parsed)


def email(value, *, required=True):
    value = str(value or "").strip().lower()
    if not value and not required:
        return None
    if not re.fullmatch(r"\S+@\S+\.\S+", value) or len(value) > 254:
        error(400, "Enter a valid email address.")
    return value


def money(value, label, *, required=True):
    value = re.sub(r"[,\s]", "", str(value if value is not None else ""))
    if not value and not required:
        return None
    if not value:
        error(400, f"Enter {label}.")
    if not re.fullmatch(r"[0-9]{1,10}(\.[0-9]{1,2})?", value):
        error(400, f"Enter {label} as a number, like 25000 or 25000.50.")
    whole, _, fraction = value.partition(".")
    return int(whole) * 100 + int(fraction.ljust(2, "0"))


def one_of(value, choices, label):
    if value not in choices:
        error(400, f"Choose a valid {label}.")
    return value


def https_url(value):
    try:
        url = urlsplit(str(value or "").strip())
        if url.scheme != "https" or not url.hostname or url.username is not None or url.password is not None:
            return None
        if any(char.isspace() or char in "\\%@" for char in url.hostname) or "\\" in url.netloc:
            return None
        host = url.hostname
        host = f"[{host}]" if ":" in host else host.encode("idna").decode()
        if url.port and url.port != 443:
            host += f":{url.port}"
        return urlunsplit(("https", host, quote(url.path or "/", safe="/%:@!$&'()*+,;=-._~"),
                           quote(url.query, safe="/%?:@!$&'()*+,;=-._~"), quote(url.fragment, safe="/%?:@!$&'()*+,;=-._~")))
    except (ValueError, UnicodeError):
        return None


def format_date(value):
    try:
        parsed = CalendarDate.fromisoformat(value)
    except ValueError:
        return value
    year = f" {parsed.year}" if parsed.year != datetime.now().year else ""
    return f"{parsed.day} {parsed.strftime('%b')}{year}"


def format_money(amount, currency):
    symbols = {"INR": "₹", "USD": "$", "EUR": "€", "GBP": "£", "AUD": "A$", "CAD": "CA$", "AED": "AED\u00a0", "SGD": "SGD\u00a0"}
    return symbols[currency] + f"{amount // 100:,}" + (f".{amount % 100:02d}" if amount % 100 else "")


def log(db, client_id, message, at=None):
    db.execute("INSERT INTO history(id, client_id, message, at) VALUES(?, ?, ?, ?)",
               (uid(), client_id, message, at or iso()))


def client_id(db, name, *, allow_archived=False):
    row = db.execute("SELECT id, archived FROM clients WHERE name = ?", (str(name or ""),)).fetchone()
    if not row:
        error(400, "Choose an existing client.")
    if row["archived"] and not allow_archived:
        error(400, "Restore this client first.")
    return row["id"]


def setting(db, key):
    row = db.execute("SELECT value FROM settings WHERE key = ?", (key,)).fetchone()
    return row["value"] if row else ""


def find_request(db, request_id):
    return db.execute(f"SELECT r.*, {WAITING_ON} FROM requests r WHERE r.id = ?", (str(request_id or ""),)).fetchone()
