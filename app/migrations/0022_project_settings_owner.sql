-- When Miguel last saved a project's stage or guidelines in the app. NULL: he hasn't, so agents may
-- propose them through `set_project`. Once set, only the app changes them. Agents can't clear it.
ALTER TABLE projects ADD COLUMN settings_owner_at INTEGER;

-- Existing projects that already have guidelines or a non-default stage: treat them as Miguel's.
UPDATE projects SET settings_owner_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000
WHERE guidelines IS NOT NULL OR stage <> 'building';
