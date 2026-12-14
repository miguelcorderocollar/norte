-- Notes keep the page they were shared from, and search filters (#157).
-- 1. A shared link's URL and page title are fields on the note; the note text is unchanged.
ALTER TABLE feedback_items ADD COLUMN source_url TEXT;
ALTER TABLE feedback_items ADD COLUMN source_title TEXT;
CREATE INDEX feedback_items_source ON feedback_items(source_url) WHERE source_url IS NOT NULL;
-- Listing notes across threads by project, status and date.
CREATE INDEX feedback_items_created ON feedback_items(created_at) WHERE deleted_at IS NULL;

-- 2. search_meta says more about each row, so tag, priority, kind, date and link filters run inside the query.
--    `person` scopes every row. Deleted notes (and comments on them) are left out.
DROP VIEW search_meta;
CREATE VIEW search_meta AS
  SELECT 'project' AS kind, p.id AS ref, p.person AS person, p.id AS project_id, NULL AS status, NULL AS tag, NULL AS priority, NULL AS card_kind, p.last_activity_at AS at, NULL AS source_url FROM projects p
  UNION ALL SELECT 'card', CAST(c.id AS TEXT), c.person, c.project_id, c.status, NULL, c.priority, c.kind, c.created_at, NULL FROM cards c
  UNION ALL SELECT 'thread', CAST(t.id AS TEXT), t.person, t.project_id, t.status, NULL, NULL, NULL, t.updated_at, NULL FROM feedback_threads t
  UNION ALL SELECT 'item', CAST(i.id AS TEXT), t.person, t.project_id, i.status, i.tag, NULL, NULL, i.created_at, i.source_url
    FROM feedback_items i JOIN feedback_threads t ON t.id = i.thread_id WHERE i.deleted_at IS NULL
  UNION ALL SELECT 'comment', CAST(m.id AS TEXT), t.person, t.project_id, i.status, i.tag, NULL, NULL, m.created_at, i.source_url
    FROM feedback_comments m JOIN feedback_items i ON i.id = m.item_id JOIN feedback_threads t ON t.id = i.thread_id WHERE i.deleted_at IS NULL;
