-- Follow-ups from the review of #58 (#63).

-- 1. Comments follow a moved note in search. Moving an item changes the parent thread of its comments too.
DROP TRIGGER search_item_move;
CREATE TRIGGER search_item_move AFTER UPDATE OF thread_id ON feedback_items BEGIN
  DELETE FROM search_index WHERE rowid = 4000000000 + new.id;
  INSERT INTO search_index (rowid, kind, ref, parent, title, body) SELECT rid, kind, ref, parent, title, body FROM search_src_item WHERE sid = new.id;
  DELETE FROM search_index WHERE rowid IN (SELECT 5000000000 + id FROM feedback_comments WHERE item_id = new.id);
  INSERT INTO search_index (rowid, kind, ref, parent, title, body)
    SELECT rid, kind, ref, parent, title, body FROM search_src_comment WHERE sid IN (SELECT id FROM feedback_comments WHERE item_id = new.id);
END;
-- Repair comments of notes that were already moved: reindex every comment from its current thread.
DELETE FROM search_index WHERE rowid IN (SELECT 5000000000 + id FROM feedback_comments);
INSERT INTO search_index (rowid, kind, ref, parent, title, body) SELECT rid, kind, ref, parent, title, body FROM search_src_comment;

-- 2. One Inbox per person. If two were ever made, fold the extras into the oldest first (the move trigger keeps search right).
UPDATE feedback_items SET thread_id = (
    SELECT MIN(t2.id) FROM feedback_threads t2 WHERE t2.is_inbox = 1 AND t2.person = (SELECT t3.person FROM feedback_threads t3 WHERE t3.id = feedback_items.thread_id))
  WHERE thread_id IN (SELECT t.id FROM feedback_threads t WHERE t.is_inbox = 1 AND t.id > (SELECT MIN(t2.id) FROM feedback_threads t2 WHERE t2.is_inbox = 1 AND t2.person = t.person));
DELETE FROM feedback_threads WHERE is_inbox = 1 AND id > (SELECT MIN(t2.id) FROM feedback_threads t2 WHERE t2.is_inbox = 1 AND t2.person = feedback_threads.person);
CREATE UNIQUE INDEX feedback_threads_one_inbox ON feedback_threads(person) WHERE is_inbox = 1;

-- 3. Idempotent quick send: the client sends a request id, a repeat returns the note already filed.
ALTER TABLE feedback_items ADD COLUMN client_id TEXT;
CREATE UNIQUE INDEX feedback_items_client_id ON feedback_items(client_id) WHERE client_id IS NOT NULL;
