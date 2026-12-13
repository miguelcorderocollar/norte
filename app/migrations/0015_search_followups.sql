-- Search follow-ups (#39). The index is derived data, so it is rebuilt from the source views.
-- 1. Projects are keyed by their TEXT id, not projects.rowid (rowid isn't stable across a table rebuild).
--    search_index rowids for projects are 1e9 + a counter; update and delete find the row by (kind, ref).
-- 2. search_meta says each row's project and status, so filters run inside the FTS query.
-- 3. The highlight marks (control chars 2 and 3) are stripped from indexed text, so user text can't break highlighting.

DROP TRIGGER search_project_ai;
DROP TRIGGER search_project_au;
DROP TRIGGER search_project_ad;

-- Raw views say what is searchable; search_src_* strip the highlight marks on top of them.
DROP VIEW search_src_project;
DROP VIEW search_src_card;
DROP VIEW search_src_thread;
DROP VIEW search_src_item;
DROP VIEW search_src_comment;

CREATE VIEW search_raw_project AS
  SELECT p.id AS sid, 'project' AS kind, p.id AS ref, '' AS parent, p.name AS title, coalesce(p.description, '') AS body
  FROM projects p;

CREATE VIEW search_raw_card AS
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

CREATE VIEW search_raw_thread AS
  SELECT t.id AS sid, 3000000000 + t.id AS rid, 'thread' AS kind, CAST(t.id AS TEXT) AS ref, CAST(t.id AS TEXT) AS parent,
         t.title AS title, coalesce(t.description, '') AS body
  FROM feedback_threads t;

CREATE VIEW search_raw_item AS
  SELECT i.id AS sid, 4000000000 + i.id AS rid, 'item' AS kind, CAST(i.id AS TEXT) AS ref, CAST(i.thread_id AS TEXT) AS parent,
         coalesce(i.title, '') AS title, i.body AS body
  FROM feedback_items i;

CREATE VIEW search_raw_comment AS
  SELECT m.id AS sid, 5000000000 + m.id AS rid, 'comment' AS kind, CAST(m.id AS TEXT) AS ref,
         CAST((SELECT i.thread_id FROM feedback_items i WHERE i.id = m.item_id) AS TEXT) AS parent,
         '' AS title, m.body AS body
  FROM feedback_comments m;

CREATE VIEW search_src_project AS
  SELECT sid, kind, ref, parent, replace(replace(title, char(2), ''), char(3), '') AS title, replace(replace(body, char(2), ''), char(3), '') AS body FROM search_raw_project;
CREATE VIEW search_src_card AS
  SELECT sid, rid, kind, ref, parent, replace(replace(title, char(2), ''), char(3), '') AS title, replace(replace(body, char(2), ''), char(3), '') AS body FROM search_raw_card;
CREATE VIEW search_src_thread AS
  SELECT sid, rid, kind, ref, parent, replace(replace(title, char(2), ''), char(3), '') AS title, replace(replace(body, char(2), ''), char(3), '') AS body FROM search_raw_thread;
CREATE VIEW search_src_item AS
  SELECT sid, rid, kind, ref, parent, replace(replace(title, char(2), ''), char(3), '') AS title, replace(replace(body, char(2), ''), char(3), '') AS body FROM search_raw_item;
CREATE VIEW search_src_comment AS
  SELECT sid, rid, kind, ref, parent, replace(replace(title, char(2), ''), char(3), '') AS title, replace(replace(body, char(2), ''), char(3), '') AS body FROM search_raw_comment;

-- What a filter needs to know about each searchable row. Used as (kind, ref) IN (SELECT kind, ref FROM search_meta WHERE ...).
CREATE VIEW search_meta AS
  SELECT 'project' AS kind, p.id AS ref, p.id AS project_id, NULL AS status FROM projects p
  UNION ALL SELECT 'card', CAST(c.id AS TEXT), c.project_id, c.status FROM cards c
  UNION ALL SELECT 'thread', CAST(t.id AS TEXT), t.project_id, t.status FROM feedback_threads t
  UNION ALL SELECT 'item', CAST(i.id AS TEXT), t.project_id, i.status FROM feedback_items i JOIN feedback_threads t ON t.id = i.thread_id
  UNION ALL SELECT 'comment', CAST(m.id AS TEXT), t.project_id, i.status
    FROM feedback_comments m JOIN feedback_items i ON i.id = m.item_id JOIN feedback_threads t ON t.id = i.thread_id;

-- Project triggers, keyed by id.
CREATE TRIGGER search_project_ai AFTER INSERT ON projects BEGIN
  INSERT INTO search_index (rowid, kind, ref, parent, title, body)
    SELECT 1000000000 + coalesce((SELECT max(rowid) FROM search_index WHERE rowid < 2000000000) - 1000000000, 0) + 1, kind, ref, parent, title, body
    FROM search_src_project WHERE sid = new.id;
END;
CREATE TRIGGER search_project_au AFTER UPDATE OF name, description ON projects BEGIN
  DELETE FROM search_index WHERE kind = 'project' AND ref = old.id;
  INSERT INTO search_index (rowid, kind, ref, parent, title, body)
    SELECT 1000000000 + coalesce((SELECT max(rowid) FROM search_index WHERE rowid < 2000000000) - 1000000000, 0) + 1, kind, ref, parent, title, body
    FROM search_src_project WHERE sid = new.id;
END;
CREATE TRIGGER search_project_ad AFTER DELETE ON projects BEGIN
  DELETE FROM search_index WHERE kind = 'project' AND ref = old.id;
END;

-- Rebuild from the views.
DELETE FROM search_index;
INSERT INTO search_index (rowid, kind, ref, parent, title, body)
  SELECT 1000000000 + row_number() OVER (ORDER BY sid), kind, ref, parent, title, body FROM search_src_project;
INSERT INTO search_index (rowid, kind, ref, parent, title, body) SELECT rid, kind, ref, parent, title, body FROM search_src_card;
INSERT INTO search_index (rowid, kind, ref, parent, title, body) SELECT rid, kind, ref, parent, title, body FROM search_src_thread;
INSERT INTO search_index (rowid, kind, ref, parent, title, body) SELECT rid, kind, ref, parent, title, body FROM search_src_item;
INSERT INTO search_index (rowid, kind, ref, parent, title, body) SELECT rid, kind, ref, parent, title, body FROM search_src_comment;
