-- Authula hooks mirror users here. Only direct inserts need a generated ID.
CREATE TABLE "users" (
    "id" uuid PRIMARY KEY DEFAULT uuidv7(),
    "email" text NOT NULL UNIQUE,
    "first_name" text NOT NULL,
    "last_name" text,
    "image" text,
    "role" text NOT NULL DEFAULT 'user' CHECK ("role" IN ('super_user', 'user')),
    "created_at" timestamptz NOT NULL DEFAULT now(),
    "updated_at" timestamptz NOT NULL DEFAULT now(),
    "job_title" text,
    "bio" text,
    "phone" text,
    "notification_prefs" jsonb,
    "general_prefs" jsonb,
    "sharing_prefs" jsonb,
    "privacy_prefs" jsonb
);
