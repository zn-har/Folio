// SQLite storage. Kept free of Nitro auto-imports so scripts can use it too.
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

// Each entry upgrades the schema by one version (tracked in PRAGMA user_version).
const migrations = [
  `
  CREATE TABLE clients(
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL COLLATE NOCASE UNIQUE,
    archived INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE TABLE accounts(
    email TEXT PRIMARY KEY,
    password TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('owner','client')),
    client_id TEXT REFERENCES clients(id) ON DELETE CASCADE,
    CHECK((role = 'owner') = (client_id IS NULL))
  );
  CREATE UNIQUE INDEX single_owner ON accounts(role) WHERE role = 'owner';
  CREATE TABLE sessions(
    hash TEXT PRIMARY KEY,
    email TEXT NOT NULL REFERENCES accounts(email) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE invites(
    hash TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE requests(
    id TEXT PRIMARY KEY,
    client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    owner TEXT NOT NULL CHECK(owner IN ('You','Client')),
    due_date TEXT,
    follow_date TEXT,
    agreed INTEGER NOT NULL DEFAULT 0,
    booking INTEGER NOT NULL DEFAULT 0,
    done INTEGER NOT NULL DEFAULT 0,
    reminder_email TEXT,
    submission TEXT,
    attachment_id TEXT,
    attachment_name TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX requests_client ON requests(client_id);
  CREATE TABLE meetings(
    id TEXT PRIMARY KEY,
    client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    request_id TEXT REFERENCES requests(id) ON DELETE SET NULL,
    dependency_id TEXT REFERENCES requests(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    starts_at TEXT NOT NULL,
    canceled INTEGER NOT NULL DEFAULT 0,
    provider_id TEXT UNIQUE,
    provider_ts INTEGER
  );
  CREATE INDEX meetings_client ON meetings(client_id);
  CREATE TABLE history(
    id TEXT PRIMARY KEY,
    client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    message TEXT NOT NULL,
    at TEXT NOT NULL
  );
  CREATE INDEX history_client ON history(client_id, at);
  CREATE TABLE attachments(id TEXT PRIMARY KEY, bytes BLOB NOT NULL);
  CREATE TABLE reminders(id TEXT PRIMARY KEY, sent_at TEXT NOT NULL);
  CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `,
  `
  CREATE TABLE login_attempts(key TEXT PRIMARY KEY, count INTEGER NOT NULL, reset_at INTEGER NOT NULL);
  `,
  // Project terms per client, and the payment plan (advance, phases, final).
  // Money is stored in minor units (paise, cents) so sums are exact.
  `
  ALTER TABLE clients ADD COLUMN fee INTEGER;
  ALTER TABLE clients ADD COLUMN currency TEXT NOT NULL DEFAULT 'INR';
  ALTER TABLE clients ADD COLUMN start_date TEXT;
  ALTER TABLE clients ADD COLUMN end_date TEXT;
  CREATE TABLE payments(
    id TEXT PRIMARY KEY,
    client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    label TEXT NOT NULL,
    amount INTEGER NOT NULL CHECK(amount > 0),
    due_date TEXT,
    milestone TEXT,
    paid_on TEXT,
    position INTEGER NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX payments_client ON payments(client_id, position);
  `,
  // Preserve the original assignment for personal tasks. Review ownership follows status.
  `
  ALTER TABLE requests ADD COLUMN status TEXT NOT NULL DEFAULT 'requested'
    CHECK(status IN ('requested','agreed','submitted','changes_requested','done'));
  ALTER TABLE requests ADD COLUMN change_note TEXT;
  ALTER TABLE requests ADD COLUMN waiting_since TEXT;
  ALTER TABLE requests RENAME COLUMN owner TO task_for;
  UPDATE requests SET
    status = CASE WHEN done THEN 'done'
      WHEN coalesce(submission,'') <> '' OR coalesce(attachment_id,'') <> '' THEN 'submitted'
      WHEN agreed THEN 'agreed' ELSE 'requested' END,
    task_for = CASE WHEN coalesce(submission,'') <> '' OR coalesce(attachment_id,'') <> '' OR booking
      THEN 'Client' ELSE task_for END,
    waiting_since = created_at;
  ALTER TABLE requests DROP COLUMN done;
  `,
  `
  ALTER TABLE clients ADD COLUMN contact_name TEXT NOT NULL DEFAULT '';
  ALTER TABLE clients ADD COLUMN contact_email TEXT NOT NULL DEFAULT '';
  ALTER TABLE clients ADD COLUMN phone TEXT NOT NULL DEFAULT '';
  ALTER TABLE clients ADD COLUMN company TEXT NOT NULL DEFAULT '';
  CREATE TABLE client_notes(
    id TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    body TEXT NOT NULL, created_at TEXT NOT NULL
  );
  CREATE INDEX client_notes_date ON client_notes(client_id, created_at);
  ALTER TABLE payments ADD COLUMN last_reminded_on TEXT;
  `,
  `
  ALTER TABLE client_notes ADD COLUMN updated_at TEXT;
  CREATE TABLE client_note_revisions(
    note_id TEXT NOT NULL REFERENCES client_notes(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL,
    body TEXT NOT NULL,
    saved_at TEXT NOT NULL,
    PRIMARY KEY(note_id, revision)
  );
  `,
]

let database

export function openDatabase(file = process.env.FOLIO_DB_PATH || '.data/folio.db') {
  const path = resolve(file)
  mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;')
  const version = db.prepare('PRAGMA user_version').get().user_version
  for (let i = version; i < migrations.length; i++) {
    db.exec('BEGIN IMMEDIATE')
    try {
      db.exec(migrations[i])
      db.exec(`PRAGMA user_version = ${i + 1}`)
      db.exec('COMMIT')
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  }
  return db
}

export function sql() {
  return database ??= openDatabase()
}

// Runs fn inside a write transaction. fn must be synchronous (node:sqlite is), so
// nothing else can interleave between its reads and writes.
export function tx(fn, db = sql()) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn(db)
    db.exec('COMMIT')
    return result
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}
