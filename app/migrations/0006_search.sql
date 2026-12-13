-- Search everywhere: one FTS5 index over projects, cards and feedback.
-- search_index rows are keyed by rowid = code * 1e9 + id, so a trigger can replace one in O(1).
-- codes: 1 project (its implicit rowid), 2 card, 3 thread, 4 item, 5 comment.
-- WARNING: the triggers below belong to projects, cards, feedback_threads, feedback_items and
-- feedback_comments. A migration that rebuilds one of those tables (create new, copy, drop old,
-- rename) silently drops its search triggers and breaks the views. Recreate them in that
-- migration. ALTER TABLE ... ADD COLUMN is safe.
-- kind/ref/parent are stored, not indexed. title and body are what's matched.
CREATE VIRTUAL TABLE search_index USING fts5(
  kind UNINDEXED, ref UNINDEXED, parent UNINDEXED, title, body,
  tokenize = 'porter unicode61 remove_diacritics 2', prefix = '2 3'
);

-- One view per kind says what is searchable. Triggers and the backfill both read these,
-- so the text for a card is defined once. Views expose `sid` (the source row id) for lookups.
CREATE VIEW search_src_project AS
  SELECT p.rowid AS sid, 1000000000 + p.rowid AS rid, 'project' AS kind, p.id AS ref, '' AS parent,
         p.name AS title, coalesce(p.description, '') AS body
  FROM projects p;

CREATE VIEW search_src_card AS
  SELECT c.id AS sid, 2000000000 + c.id AS rid, 'card' AS kind, CAST(c.id AS TEXT) AS ref, '' AS parent,
         c.ask AS title,
         trim(
           c.why || ' ' || coalesce(c.details, '') || ' ' || c.default_action
           || ' ' || coalesce((SELECT group_concat(j.value, ' ') FROM json_each(c.choices) j), '')
           || ' ' || coalesce(json_extract(c.answer, '$.choice'), '') || ' ' || coalesce(json_extract(c.answer, '$.text'), '')
           || ' ' || coalesce(c.decline_reason, '') || ' ' || coalesce(c.pickup_note, '')
           || ' ' || coalesce((SELECT group_concat(coalesce(json_extract(f.value, '$.q'), '') || ' ' || coalesce(json_extract(f.value, '$.a'), ''), ' ') FROM json_each(c.followups) f), '')
         ) AS body
  FROM cards c;

CREATE VIEW search_src_thread AS
  SELECT t.id AS sid, 3000000000 + t.id AS rid, 'thread' AS kind, CAST(t.id AS TEXT) AS ref, CAST(t.id AS TEXT) AS parent,
         t.title AS title, coalesce(t.description, '') AS body
  FROM feedback_threads t;

CREATE VIEW search_src_item AS
  SELECT i.id AS sid, 4000000000 + i.id AS rid, 'item' AS kind, CAST(i.id AS TEXT) AS ref, CAST(i.thread_id AS TEXT) AS parent,
         '' AS title, i.body AS body
  FROM feedback_items i;

CREATE VIEW search_src_comment AS
  SELECT m.id AS sid, 5000000000 + m.id AS rid, 'comment' AS kind, CAST(m.id AS TEXT) AS ref,
         CAST((SELECT i.thread_id FROM feedback_items i WHERE i.id = m.item_id) AS TEXT) AS parent,
         '' AS title, m.body AS body
  FROM feedback_comments m;

-- Existing rows.
INSERT INTO search_index (rowid, kind, ref, parent, title, body) SELECT rid, kind, ref, parent, title, body FROM search_src_project;
INSERT INTO search_index (rowid, kind, ref, parent, title, body) SELECT rid, kind, ref, parent, title, body FROM search_src_card;
INSERT INTO search_index (rowid, kind, ref, parent, title, body) SELECT rid, kind, ref, parent, title, body FROM search_src_thread;
INSERT INTO search_index (rowid, kind, ref, parent, title, body) SELECT rid, kind, ref, parent, title, body FROM search_src_item;
INSERT INTO search_index (rowid, kind, ref, parent, title, body) SELECT rid, kind, ref, parent, title, body FROM search_src_comment;

-- Keep it current. Insert adds; update replaces (only when searchable columns change); delete removes.
CREATE TRIGGER search_project_ai AFTER INSERT ON projects BEGIN
  INSERT INTO search_index (rowid, kind, ref, parent, title, body) SELECT rid, kind, ref, parent, title, body FROM search_src_project WHERE sid = new.rowid;
END;
CREATE TRIGGER search_project_au AFTER UPDATE OF name, description ON projects BEGIN
  DELETE FROM search_index WHERE rowid = 1000000000 + new.rowid;
  INSERT INTO search_index (rowid, kind, ref, parent, title, body) SELECT rid, kind, ref, parent, title, body FROM search_src_project WHERE sid = new.rowid;
END;
CREATE TRIGGER search_project_ad AFTER DELETE ON projects BEGIN
  DELETE FROM search_index WHERE rowid = 1000000000 + old.rowid;
END;

CREATE TRIGGER search_card_ai AFTER INSERT ON cards BEGIN
  INSERT INTO search_index (rowid, kind, ref, parent, title, body) SELECT rid, kind, ref, parent, title, body FROM search_src_card WHERE sid = new.id;
END;
CREATE TRIGGER search_card_au AFTER UPDATE OF ask, why, details, followups, choices, default_action, answer, decline_reason, pickup_note ON cards BEGIN
  DELETE FROM search_index WHERE rowid = 2000000000 + new.id;
  INSERT INTO search_index (rowid, kind, ref, parent, title, body) SELECT rid, kind, ref, parent, title, body FROM search_src_card WHERE sid = new.id;
END;
CREATE TRIGGER search_card_ad AFTER DELETE ON cards BEGIN
  DELETE FROM search_index WHERE rowid = 2000000000 + old.id;
END;

CREATE TRIGGER search_thread_ai AFTER INSERT ON feedback_threads BEGIN
  INSERT INTO search_index (rowid, kind, ref, parent, title, body) SELECT rid, kind, ref, parent, title, body FROM search_src_thread WHERE sid = new.id;
END;
CREATE TRIGGER search_thread_au AFTER UPDATE OF title, description ON feedback_threads BEGIN
  DELETE FROM search_index WHERE rowid = 3000000000 + new.id;
  INSERT INTO search_index (rowid, kind, ref, parent, title, body) SELECT rid, kind, ref, parent, title, body FROM search_src_thread WHERE sid = new.id;
END;
CREATE TRIGGER search_thread_ad AFTER DELETE ON feedback_threads BEGIN
  DELETE FROM search_index WHERE rowid = 3000000000 + old.id;
END;

CREATE TRIGGER search_item_ai AFTER INSERT ON feedback_items BEGIN
  INSERT INTO search_index (rowid, kind, ref, parent, title, body) SELECT rid, kind, ref, parent, title, body FROM search_src_item WHERE sid = new.id;
END;
CREATE TRIGGER search_item_au AFTER UPDATE OF body ON feedback_items BEGIN
  DELETE FROM search_index WHERE rowid = 4000000000 + new.id;
  INSERT INTO search_index (rowid, kind, ref, parent, title, body) SELECT rid, kind, ref, parent, title, body FROM search_src_item WHERE sid = new.id;
END;
CREATE TRIGGER search_item_ad AFTER DELETE ON feedback_items BEGIN
  DELETE FROM search_index WHERE rowid = 4000000000 + old.id;
END;

CREATE TRIGGER search_comment_ai AFTER INSERT ON feedback_comments BEGIN
  INSERT INTO search_index (rowid, kind, ref, parent, title, body) SELECT rid, kind, ref, parent, title, body FROM search_src_comment WHERE sid = new.id;
END;
CREATE TRIGGER search_comment_au AFTER UPDATE OF body ON feedback_comments BEGIN
  DELETE FROM search_index WHERE rowid = 5000000000 + new.id;
  INSERT INTO search_index (rowid, kind, ref, parent, title, body) SELECT rid, kind, ref, parent, title, body FROM search_src_comment WHERE sid = new.id;
END;
CREATE TRIGGER search_comment_ad AFTER DELETE ON feedback_comments BEGIN
  DELETE FROM search_index WHERE rowid = 5000000000 + old.id;
END;
