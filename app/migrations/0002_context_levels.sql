-- Two levels of context, and asking the agent for more.
-- details: the second level, shown when Miguel taps "More context".
-- followups: JSON [{q, a?, askedAt, answeredAt?, by?}]. A card with an open
-- question has status 'needs_info' until the agent answers with add_context.
ALTER TABLE cards ADD COLUMN details TEXT;
ALTER TABLE cards ADD COLUMN followups TEXT NOT NULL DEFAULT '[]';
