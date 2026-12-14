-- Notes deleted from the app are hidden, not removed, so Undo works. Comments and links go with the note.
ALTER TABLE feedback_items ADD COLUMN deleted_at INTEGER;
