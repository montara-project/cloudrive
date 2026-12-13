-- Per-user privacy visibility edited from Settings — Privacy (profile
-- visibility, search discoverability, activity status, name on public
-- links). Same JSONB-document pattern as sharing_prefs (000009); NULL means
-- the redesign defaults.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "privacy_prefs" jsonb;
