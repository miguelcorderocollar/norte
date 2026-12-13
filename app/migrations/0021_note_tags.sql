-- Note tags (#107): a small tag on each feedback note. tag is NULL when untagged.
-- tag_source: 'auto' (Jev chose it) or 'manual' (Miguel did, and it always wins). NULL while untagged.
ALTER TABLE feedback_items ADD COLUMN tag TEXT;
ALTER TABLE feedback_items ADD COLUMN tag_source TEXT;
