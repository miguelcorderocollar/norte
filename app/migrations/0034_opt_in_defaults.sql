-- Going ahead with a card's default when nobody answers is opt-in per project (#264).
-- Only new, empty columns: every project starts with it off, and the Worker before this one ignores them.
ALTER TABLE projects ADD COLUMN defaults_on_at INTEGER;   -- when the user turned it on; NULL = off
ALTER TABLE cards ADD COLUMN default_wait_ms INTEGER;     -- the wait behind default_at; NULL = default_at - created_at

-- The Worker before this one doesn't know the setting: during a deploy, or after a rollback, its scheduler would apply
-- every overdue default at once. These three drop its writes where the setting is off, and touch nothing else.
CREATE TRIGGER defaults_opt_in_card BEFORE UPDATE OF status ON cards
WHEN NEW.status = 'defaulted' AND OLD.status = 'waiting' AND (SELECT defaults_on_at FROM projects WHERE id = NEW.project_id) IS NULL
BEGIN
  SELECT RAISE(IGNORE);
END;
CREATE TRIGGER defaults_opt_in_history BEFORE INSERT ON card_events
WHEN NEW.type = 'defaulted' AND (SELECT p.defaults_on_at FROM cards c JOIN projects p ON p.id = c.project_id WHERE c.id = NEW.card_id) IS NULL
BEGIN
  SELECT RAISE(IGNORE);
END;
CREATE TRIGGER defaults_opt_in_event BEFORE INSERT ON events
WHEN NEW.kind = 'card.defaulted' AND (SELECT defaults_on_at FROM projects WHERE id = NEW.project_id) IS NULL
BEGIN
  SELECT RAISE(IGNORE);
END;
