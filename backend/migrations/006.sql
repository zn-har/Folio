ALTER TABLE client_notes ADD COLUMN updated_at TEXT;
CREATE TABLE client_note_revisions(
  note_id TEXT NOT NULL REFERENCES client_notes(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL,
  body TEXT NOT NULL,
  saved_at TEXT NOT NULL,
  PRIMARY KEY(note_id, revision)
);
