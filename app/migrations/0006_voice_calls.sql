-- Voice calls (#15). Numbered 0006 because 0005 is taken by an open PR; renumber if the order changes.
CREATE TABLE voice_calls (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  person TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  seconds INTEGER NOT NULL DEFAULT 0,
  summary TEXT,
  actions TEXT NOT NULL DEFAULT '[]',
  usage TEXT,
  cost_usd REAL NOT NULL DEFAULT 0
);
CREATE INDEX voice_calls_person_started ON voice_calls (person, started_at)
