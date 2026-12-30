CREATE TABLE "s3_credentials" (
    "id" uuid PRIMARY KEY DEFAULT uuidv7(),
    "organization_id" uuid NOT NULL,
    "workspace_id" uuid NOT NULL,
    "user_id" uuid NOT NULL REFERENCES "users" ("id") ON DELETE RESTRICT,
    "access_key_id" text NOT NULL UNIQUE CHECK (length("access_key_id") BETWEEN 16 AND 128),
    "secret_key_encrypted" text NOT NULL CHECK (length("secret_key_encrypted") BETWEEN 16 AND 65536),
    "key_id" text NOT NULL,
    "label" text CHECK ("label" IS NULL OR length("label") BETWEEN 1 AND 255),
    "status" text NOT NULL DEFAULT 'active' CHECK ("status" IN ('active', 'revoked')),
    "last_used_at" timestamptz,
    "created_at" timestamptz NOT NULL DEFAULT now(),
    "updated_at" timestamptz NOT NULL DEFAULT now(),
    -- the credential must belong to a workspace of the carried organization
    CONSTRAINT "fk_s3_credentials_workspace" FOREIGN KEY ("workspace_id", "organization_id")
        REFERENCES "workspaces" ("id", "organization_id") ON DELETE CASCADE
);

CREATE INDEX "idx_s3_credentials_organization_id" ON "s3_credentials" ("organization_id");
CREATE INDEX "idx_s3_credentials_user_id" ON "s3_credentials" ("user_id");
CREATE INDEX "idx_s3_credentials_workspace_id" ON "s3_credentials" ("workspace_id");
