-- Which realtime model a call used (#50), so its cost uses that model's prices. Older calls are NULL: the mini.
ALTER TABLE voice_calls ADD COLUMN model TEXT;
