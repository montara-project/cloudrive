-- Per-user sharing defaults edited from Settings — Sharing & Links (default
-- link ticket fields plus the share-path rules). Same JSONB-document pattern
-- as general_prefs (000008); NULL means the redesign defaults. There is no
-- public-link table yet, so these prefs are the stored contract the future
-- link/share services will read.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "sharing_prefs" jsonb;
