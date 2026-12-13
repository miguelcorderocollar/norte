-- Voice calls (#38): each change a call's tools made, recorded as it happens, so the summary counts what was done, not what the model says.
-- Numbered after 0007; renumber if another migration lands first.
CREATE TABLE voice_call_actions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  call_id INTEGER NOT NULL REFERENCES voice_calls(id),
  kind TEXT NOT NULL,
  tool TEXT NOT NULL,
  card_id INTEGER,
  project_id TEXT,
  text TEXT NOT NULL DEFAULT '',
  at INTEGER NOT NULL
);
CREATE INDEX voice_call_actions_call ON voice_call_actions (call_id);
CREATE INDEX voice_call_actions_project ON voice_call_actions (project_id, call_id);
