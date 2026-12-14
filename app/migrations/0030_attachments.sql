-- Images on notes, comments, cards and card answers (#91). The bytes live in the private R2 bucket
-- `norte-attachments`; this table is the only index of them (the Worker never lists the bucket).
--
-- Who can see an attachment follows what it belongs to: a card's project, a note's thread. So moving a
-- note to another project, or sharing a project, needs no change here. An upload that isn't attached yet
-- (target_type NULL) is only its uploader's, and the scheduler deletes it after a day.
CREATE TABLE attachments (
  id TEXT PRIMARY KEY,
  person TEXT NOT NULL,
  target_type TEXT CHECK (target_type IN ('feedback_item', 'feedback_comment', 'card', 'card_answer')),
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
CREATE INDEX attachments_target ON attachments(target_type, target_id);
CREATE INDEX attachments_pending ON attachments(created_at) WHERE target_type IS NULL;

-- Uploads per person and UTC day. Each upload is one R2 write (a Class A operation), counted when the
-- write is attempted. Rows are never deleted, so deleting an image never gives an upload back.
-- The month's total is the sum of its days.
CREATE TABLE attachment_usage (
  person TEXT NOT NULL,
  day TEXT NOT NULL,
  uploads INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (person, day)
);
CREATE INDEX attachment_usage_day ON attachment_usage(day);
