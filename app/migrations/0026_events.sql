-- One append-only log of what changed (#153). The id is the cursor: `/api/changes?after=` and MCP `check since`.
-- Every card and note change writes one row in the same batch as the change. AUTOINCREMENT so a pruned id is never reused.
CREATE TABLE events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  person TEXT NOT NULL DEFAULT 'me',
  project_id TEXT,
  kind TEXT NOT NULL,
  subject_id INTEGER NOT NULL,
  actor TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX events_person ON events(person, id);
CREATE INDEX events_at ON events(at);
