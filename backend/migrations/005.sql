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
