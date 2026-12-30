CREATE TABLE "providers" (
    "id" uuid PRIMARY KEY DEFAULT uuidv7(),
    "slug" text NOT NULL UNIQUE CHECK (length("slug") BETWEEN 1 AND 100),
    "name" text NOT NULL CHECK (length("name") BETWEEN 1 AND 255),
    "protocol" text NOT NULL CHECK ("protocol" IN ('oauth2_cloud', 's3_compatible', 'webdav', 'ftp', 'smb', 'local')),
    "auth_type" text NOT NULL CHECK ("auth_type" IN ('oauth2', 'access_key', 'password')),
    "capabilities" jsonb,
    "is_active" boolean NOT NULL DEFAULT true,
    "deleted_at" timestamptz,
    "created_at" timestamptz NOT NULL DEFAULT now(),
    "updated_at" timestamptz NOT NULL DEFAULT now()
);
