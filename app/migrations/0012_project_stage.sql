-- Project stage and agent guidelines. Stage is 'building' or 'live'. Guidelines are optional Markdown.
ALTER TABLE projects ADD COLUMN stage TEXT NOT NULL DEFAULT 'building';
ALTER TABLE projects ADD COLUMN guidelines TEXT;

-- What each agent last saw, so `check` shows stage and guidelines once, then again only after a change.
CREATE TABLE agent_guidelines_seen (
  project_id TEXT NOT NULL,
  agent TEXT NOT NULL,        -- "agent @ machine"
  stamp TEXT NOT NULL,        -- fingerprint of stage + guidelines
  seen_at INTEGER NOT NULL,
  PRIMARY KEY (project_id, agent)
);

UPDATE projects SET stage = 'building', guidelines = 'Norte is built by agents, so decide for yourself.
- Small, reversible things: just decide, and say what you chose in the PR.
- Cards are for money, secrets, deleting data, taste or direction, and choices that are hard to undo.
- Shipping a working app matters more than polish. One light review for anything non-trivial.
- The coordinator merges reviewed PRs and deploys. Changing secrets, deleting data or anything that costs money needs Miguel''s yes.'
WHERE id = 'norte' AND guidelines IS NULL;
