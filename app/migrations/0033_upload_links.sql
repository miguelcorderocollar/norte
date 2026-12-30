-- One-time upload links (#262): an agent connected over MCP sends one image without a key.
-- Only the token's SHA-256 is stored. A link belongs to the person and the app (or agent key) that asked.
-- Rows stay an hour after they're made, used or not: they are also the hourly limit's count.
CREATE TABLE upload_links (
  token_hash TEXT PRIMARY KEY,
  person TEXT NOT NULL,
  user_id TEXT,                        -- OAuth: the signed-in user, with client_id
  client_id TEXT,
  key_id INTEGER,                      -- an agent key (tokens.id). None of the three: the local dev key
  scopes TEXT NOT NULL,                -- what the caller could do when it asked, space-separated
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);
CREATE INDEX upload_links_person ON upload_links(person, created_at);
