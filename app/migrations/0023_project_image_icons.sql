-- Real image icons for projects (#128). Bytes live in their own table so project lists stay small.
-- icon_image_at: when the image last changed (the cache-busting `v`); NULL means no image.
-- icon_owner_at: when Miguel last uploaded or removed an image in the app. Once set, `set_project` can't touch the image.
CREATE TABLE project_icons (
  project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  data BLOB NOT NULL,
  content_type TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
ALTER TABLE projects ADD COLUMN icon_image_at INTEGER;
ALTER TABLE projects ADD COLUMN icon_owner_at INTEGER;
