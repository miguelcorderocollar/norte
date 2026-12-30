-- Going ahead with a card's default when nobody answers is opt-in per project (#264).
-- Only new, empty columns: every project starts with it off, and the Worker before this one ignores them.
ALTER TABLE projects ADD COLUMN defaults_on_at INTEGER;   -- when the user turned it on; NULL = off
ALTER TABLE cards ADD COLUMN default_wait_ms INTEGER;     -- the wait behind default_at; NULL = default_at - created_at
