-- Per-project settings: what agents may do alone, mute, voice calls, default wait, archive.
-- Every column is new and has a default, so existing rows keep working.
ALTER TABLE projects ADD COLUMN allow_merge INTEGER NOT NULL DEFAULT 0;
ALTER TABLE projects ADD COLUMN allow_deploy INTEGER NOT NULL DEFAULT 0;
ALTER TABLE projects ADD COLUMN allow_prod_data INTEGER NOT NULL DEFAULT 0;
ALTER TABLE projects ADD COLUMN allow_spend INTEGER NOT NULL DEFAULT 0;
ALTER TABLE projects ADD COLUMN spend_cap_usd REAL;          -- monthly cap in dollars; NULL = no cap stated
ALTER TABLE projects ADD COLUMN muted INTEGER NOT NULL DEFAULT 0;
ALTER TABLE projects ADD COLUMN in_calls INTEGER NOT NULL DEFAULT 1;
ALTER TABLE projects ADD COLUMN default_wait_days REAL;      -- NULL = the global default
ALTER TABLE projects ADD COLUMN archived_at INTEGER;         -- NULL = active

-- Building projects start with merging and deploying allowed (Live ones start with everything off).
UPDATE projects SET allow_merge = 1, allow_deploy = 1 WHERE stage = 'building';
