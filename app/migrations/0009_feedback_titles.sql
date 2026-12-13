-- Short titles for feedback items (#20). A title is made from the body at once (first words,
-- source 'fallback'), then a cheap model replaces it ('auto'). Miguel's own edit is 'manual' and never overwritten.
ALTER TABLE feedback_items ADD COLUMN title TEXT;
ALTER TABLE feedback_items ADD COLUMN title_source TEXT;
-- Threads keep their required title; a thread started with no title gets one the same way. Existing threads were typed by hand.
ALTER TABLE feedback_threads ADD COLUMN title_source TEXT NOT NULL DEFAULT 'manual';

-- Search: item titles are indexed (the item view now has a title column).
DROP VIEW search_src_item;
CREATE VIEW search_src_item AS
  SELECT i.id AS sid, 4000000000 + i.id AS rid, 'item' AS kind, CAST(i.id AS TEXT) AS ref, CAST(i.thread_id AS TEXT) AS parent,
         coalesce(i.title, '') AS title, i.body AS body
  FROM feedback_items i;

DROP TRIGGER search_item_au;
CREATE TRIGGER search_item_au AFTER UPDATE OF body, title ON feedback_items BEGIN
  DELETE FROM search_index WHERE rowid = 4000000000 + new.id;
  INSERT INTO search_index (rowid, kind, ref, parent, title, body) SELECT rid, kind, ref, parent, title, body FROM search_src_item WHERE sid = new.id;
END;
