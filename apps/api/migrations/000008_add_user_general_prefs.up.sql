-- Per-user general preferences edited from Settings — General (language,
-- date format, time zone, upload behaviour). Same JSONB-document pattern as
-- notification_prefs (000007); NULL means the redesign defaults.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "general_prefs" jsonb;
