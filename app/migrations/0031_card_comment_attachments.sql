-- Allow uploads to belong to an individual card history comment.
CREATE TABLE attachments_new (
  id TEXT PRIMARY KEY,
  person TEXT NOT NULL,
  target_type TEXT CHECK (target_type IN ('feedback_item', 'feedback_comment', 'card', 'card_answer', 'card_comment')),
  target_id INTEGER,
  r2_key TEXT NOT NULL UNIQUE,
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  width INTEGER,
  height INTEGER,
  created_by TEXT NOT NULL CHECK (created_by IN ('me', 'agent')),
  created_by_name TEXT,
  created_at INTEGER NOT NULL,
  CHECK ((target_type IS NULL) = (target_id IS NULL))
);
INSERT INTO attachments_new SELECT * FROM attachments;
DROP TABLE attachments;
ALTER TABLE attachments_new RENAME TO attachments;
CREATE INDEX attachments_target ON attachments(target_type, target_id);
CREATE INDEX attachments_pending ON attachments(created_at) WHERE target_type IS NULL;
