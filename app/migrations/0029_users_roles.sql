-- Users, invites and shared projects (#88). Additive: no row is rewritten, nothing is dropped.
--
-- Every row Norte has today says `person = 'me'`. That key stays: the oldest user (whoever set Norte up)
-- is mapped to 'me', so everything that exists keeps belonging to them. Anyone else's person key is
-- their user id (see the `persons` view).

-- Person keys that aren't the user id. Today only the legacy owner ('me').
CREATE TABLE people (
  user_id TEXT PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  person TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);
INSERT INTO people (user_id, person, created_at)
  SELECT id, 'me', CAST(strftime('%s', 'now') AS INTEGER) * 1000 FROM "user" ORDER BY "createdAt" ASC, id ASC LIMIT 1;

-- Every signed-up person with their person key.
CREATE VIEW persons AS
  SELECT u.id AS user_id, COALESCE(pp.person, u.id) AS person, COALESCE(NULLIF(trim(u.name), ''), u.email) AS name, u.email AS email, u.image AS image, u."createdAt" AS created_at
  FROM "user" u LEFT JOIN people pp ON pp.user_id = u.id;

-- A project's owner is `projects.person`. Members see and answer its cards and notes.
CREATE TABLE project_members (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  person TEXT NOT NULL,
  added_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (project_id, person)
);
CREATE INDEX project_members_person ON project_members(person);
CREATE INDEX projects_person ON projects(person);

-- Who can see which project: its owner and its members.
CREATE VIEW project_access AS
  SELECT id AS project_id, person, 'owner' AS role FROM projects
  UNION ALL SELECT project_id, person, 'member' AS role FROM project_members;

-- Who can see which notes thread: a project's threads go with the project; the rest (the Inbox) with their person.
CREATE VIEW thread_access AS
  SELECT t.id AS thread_id, a.person AS person FROM feedback_threads t JOIN project_access a ON a.project_id = t.project_id
  UNION ALL SELECT id AS thread_id, person FROM feedback_threads WHERE project_id IS NULL;

-- Invites from the admin: an email (magic link) or a GitHub login. Stored lower-case. They add to the
-- ALLOWED_EMAILS / ALLOWED_GITHUB allow-lists, which stay as the bootstrap.
CREATE TABLE invites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT,
  github TEXT,
  invited_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  accepted_at INTEGER,
  account_id TEXT,                    -- GitHub's account id once the invite is used, so removing the person removes it
  CHECK ((email IS NULL) <> (github IS NULL))
);
CREATE UNIQUE INDEX invites_email ON invites(email) WHERE email IS NOT NULL;
CREATE UNIQUE INDEX invites_github ON invites(github) WHERE github IS NOT NULL;

-- Which person a push or digest already told about a card. `cards.notified_at` was one value for everyone.
CREATE TABLE card_notified (
  person TEXT NOT NULL,
  card_id INTEGER NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (person, card_id)
);
INSERT INTO card_notified (person, card_id, at) SELECT person, id, notified_at FROM cards WHERE notified_at IS NOT NULL;

-- Who answered or declined a card, when it wasn't the owner the agents write for (#88 review).
ALTER TABLE cards ADD COLUMN answered_by TEXT;
ALTER TABLE cards ADD COLUMN answered_by_name TEXT;
ALTER TABLE card_events ADD COLUMN actor_person TEXT;

-- Model calls on the admin's OpenRouter key (transcription, quick-note routing and titles), per person
-- and day, so people who aren't admins have a daily cap.
CREATE TABLE ai_usage (
  person TEXT NOT NULL,
  day TEXT NOT NULL,                  -- YYYY-MM-DD, UTC
  calls INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (person, day)
);

-- GitHub logins seen at sign-in, by GitHub account id, so People can tell who is still on ALLOWED_GITHUB.
CREATE TABLE github_logins (
  account_id TEXT PRIMARY KEY,
  login TEXT NOT NULL,
  seen_at INTEGER NOT NULL
);
