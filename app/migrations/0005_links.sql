-- Links to issues, PRs and pages (see shared/links.ts).
-- Cards already have a `links` JSON column; old rows hold [{label, url}] and are
-- upgraded to the Link shape when read. Feedback items get the column now.
ALTER TABLE feedback_items ADD COLUMN links TEXT NOT NULL DEFAULT '[]'
