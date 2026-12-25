-- Per-user notification preferences edited from Settings — Notifications.
-- Stored as one JSONB document (lane toggles + digest cadence) so the wire
-- shape on PATCH /v1/me stays the single prefs object the board edits.
-- NULL means "design defaults" (shares/links/storage on, summary/news off,
-- weekly digest) — resolved server-side default, never a stored copy.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "notification_prefs" jsonb;
