-- Relations between Norte things (#77): card to card, card to feedback item.
-- kind: follows (from = the new card, to = the earlier card), from_feedback (from = card, to = feedback item), related.
CREATE TABLE relations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  person TEXT NOT NULL DEFAULT 'me',
  kind TEXT NOT NULL,
  from_type TEXT NOT NULL,   -- card | feedback
  from_id INTEGER NOT NULL,
  to_type TEXT NOT NULL,     -- card | feedback
  to_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (kind, from_type, from_id, to_type, to_id)
);
CREATE INDEX relations_from ON relations(from_type, from_id);
CREATE INDEX relations_to ON relations(to_type, to_id);

-- A status change keeps one muted note on the item instead of a comment.
ALTER TABLE feedback_items ADD COLUMN status_note TEXT;
ALTER TABLE feedback_items ADD COLUMN status_note_at INTEGER;

-- Move the latest old "Status → …" comment of each item into the note, then remove those comments (the search trigger cleans the index).
UPDATE feedback_items SET
  status_note = (
    SELECT CASE WHEN instr(m.body, ': ') > 0 THEN substr(m.body, instr(m.body, ': ') + 2) END
    FROM feedback_comments m WHERE m.item_id = feedback_items.id AND m.author = 'agent' AND m.body LIKE 'Status → %'
    ORDER BY m.created_at DESC, m.id DESC LIMIT 1),
  status_note_at = (
    SELECT m.created_at FROM feedback_comments m WHERE m.item_id = feedback_items.id AND m.author = 'agent' AND m.body LIKE 'Status → %'
    ORDER BY m.created_at DESC, m.id DESC LIMIT 1);
DELETE FROM feedback_comments WHERE author = 'agent' AND body LIKE 'Status → %';
