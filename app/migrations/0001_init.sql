-- Norte v0 schema. Times are epoch milliseconds. JSON columns hold small objects.
-- Every row carries `person` so a second person later is a filter, not a migration.

CREATE TABLE projects (
  id TEXT PRIMARY KEY,                -- slug, e.g. "norte"
  person TEXT NOT NULL DEFAULT 'me',
  name TEXT NOT NULL,
  description TEXT,
  repo_url TEXT,
  interrupt INTEGER NOT NULL DEFAULT 0,  -- 1 = blocking cards here may notify immediately
  budget INTEGER,                        -- NULL = use the global default
  created_at INTEGER NOT NULL,
  last_activity_at INTEGER NOT NULL
);

CREATE TABLE cards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  person TEXT NOT NULL DEFAULT 'me',
  project_id TEXT NOT NULL REFERENCES projects(id),
  type TEXT NOT NULL,                 -- question | offer | approval
  ask TEXT NOT NULL,
  why TEXT NOT NULL,
  choices TEXT NOT NULL DEFAULT '[]', -- JSON string[]
  recommended TEXT,                   -- one of choices, or free text
  default_action TEXT NOT NULL,
  default_at INTEGER NOT NULL,
  reply_to TEXT NOT NULL DEFAULT '{}',-- JSON {branch, thread, session, plan}
  links TEXT NOT NULL DEFAULT '[]',   -- JSON [{label, url}]
  kind TEXT NOT NULL,                 -- see shared/model.ts KINDS
  effort TEXT NOT NULL,               -- tap | minute | think
  blocking INTEGER NOT NULL DEFAULT 0,
  asked_by TEXT NOT NULL DEFAULT '{}',-- JSON {host, machine, agent}
  status TEXT NOT NULL DEFAULT 'waiting', -- waiting | answered | picked_up | declined | defaulted | withdrawn
  deferred_until INTEGER,
  answer TEXT,                        -- JSON {choice?, text?, via}
  answered_at INTEGER,
  decline_reason TEXT,
  picked_up_at INTEGER,
  picked_up_by TEXT,
  pickup_note TEXT,
  delivered_at INTEGER,               -- first time an agent saw the outcome via check
  notified_at INTEGER,                -- included in a push/digest
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX cards_status ON cards(person, status);
CREATE INDEX cards_project ON cards(project_id, status);

CREATE TABLE card_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  card_id INTEGER NOT NULL REFERENCES cards(id),
  at INTEGER NOT NULL,
  actor TEXT NOT NULL,                -- me | agent | norte
  actor_name TEXT,
  type TEXT NOT NULL,                 -- asked | merged | updated | note | answered | declined | deferred | defaulted | delivered | picked_up | withdrawn | reopened
  body TEXT
);
CREATE INDEX card_events_card ON card_events(card_id);

CREATE TABLE feedback_threads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  person TEXT NOT NULL DEFAULT 'me',
  project_id TEXT REFERENCES projects(id),
  title TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'open',  -- open | closed
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE feedback_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  thread_id INTEGER NOT NULL REFERENCES feedback_threads(id),
  author TEXT NOT NULL,               -- me | agent
  author_name TEXT,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new', -- new | seen | in_progress | addressed | wont_do
  seen_by_agent_at INTEGER,
  seen_by_me_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX feedback_items_thread ON feedback_items(thread_id);

CREATE TABLE feedback_comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id INTEGER NOT NULL REFERENCES feedback_items(id),
  author TEXT NOT NULL,               -- me | agent
  author_name TEXT,
  body TEXT NOT NULL,
  seen_by_agent_at INTEGER,
  seen_by_me_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX feedback_comments_item ON feedback_comments(item_id);

CREATE TABLE settings (
  person TEXT PRIMARY KEY,
  data TEXT NOT NULL                  -- JSON, see shared/model.ts Settings
);

CREATE TABLE tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  person TEXT NOT NULL DEFAULT 'me',
  name TEXT NOT NULL,                 -- e.g. "laptop", "vps"
  token_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER,
  revoked_at INTEGER
);

CREATE TABLE push_subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  person TEXT NOT NULL DEFAULT 'me',
  endpoint TEXT NOT NULL UNIQUE,
  device TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  person TEXT NOT NULL DEFAULT 'me',
  at INTEGER NOT NULL,
  kind TEXT NOT NULL,                 -- digest | interrupt | every | test
  slot TEXT,                          -- e.g. "2026-12-13 19:00" so a digest slot fires once
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  url TEXT NOT NULL DEFAULT '/',
  card_ids TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX notifications_slot ON notifications(person, slot);
