-- Old slugs of renamed projects (#255). A project's slug is its id; renaming moves every row to the new id
-- and keeps the old one here, so agents, links and bookmarks that still say it reach the project.
-- An alias is never also a project id: renaming and creating a project both check this table.
-- Removing an alias frees the slug for a new project.
CREATE TABLE project_aliases (
  alias TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
);
CREATE INDEX project_aliases_project ON project_aliases(project_id);
