-- One-tap feedback (#32). A note is filed into the "Inbox" thread at once and a cheap model moves it
-- to the right project's thread a moment later. 'pending' = the model hasn't answered yet.
ALTER TABLE feedback_threads ADD COLUMN is_inbox INTEGER NOT NULL DEFAULT 0;
ALTER TABLE feedback_items ADD COLUMN routing TEXT;

-- Moving a note to another thread keeps search pointing at the right thread.
CREATE TRIGGER search_item_move AFTER UPDATE OF thread_id ON feedback_items BEGIN
  DELETE FROM search_index WHERE rowid = 4000000000 + new.id;
  INSERT INTO search_index (rowid, kind, ref, parent, title, body) SELECT rid, kind, ref, parent, title, body FROM search_src_item WHERE sid = new.id;
END;
