-- Project icon and accent, chosen in Project settings. NULL icon means a letter from the name.
ALTER TABLE projects ADD COLUMN icon TEXT;
ALTER TABLE projects ADD COLUMN accent TEXT;
