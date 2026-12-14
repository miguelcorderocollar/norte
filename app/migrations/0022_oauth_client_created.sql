-- Open OAuth registration is capped (#116): each register counts the unapproved clients from the last day.
-- This index keeps that count to the recent rows instead of the whole table.
create index "oauthClient_createdAt_idx" on "oauthClient" ("createdAt");
