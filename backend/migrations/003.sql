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
