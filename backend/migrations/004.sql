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
