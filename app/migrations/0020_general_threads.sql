-- Every project has a "General" notes thread (#94). Quick notes routed to a project land there unless a sub-thread fits.
ALTER TABLE feedback_threads ADD COLUMN is_general INTEGER NOT NULL DEFAULT 0;
-- One General per project: two racing creates can't make two.
CREATE UNIQUE INDEX feedback_threads_one_general ON feedback_threads(project_id) WHERE is_general = 1;
-- Backfill: a General thread for each existing project that lacks one.
INSERT INTO feedback_threads (person, project_id, title, title_source, description, is_general, created_at, updated_at)
  SELECT p.person, p.id, 'General', 'manual', 'Notes for the whole project. Start a thread for a topic of its own.', 1, p.created_at, p.created_at
  FROM projects p;
