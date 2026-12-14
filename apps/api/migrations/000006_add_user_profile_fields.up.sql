-- App-side profile fields shown on the Settings — Profile board.
-- first/last name, email and image stay mirrored from Authula (see 000001);
-- job title, bio and phone are application-owned profile data edited from
-- PATCH /v1/me, so they live only here.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "job_title" text;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "bio" text;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "phone" text;
