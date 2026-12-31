CREATE TABLE "storage_accounts" (
    "id" uuid PRIMARY KEY DEFAULT uuidv7(),
    "organization_id" uuid NOT NULL,
    "workspace_id" uuid NOT NULL,
    "provider_id" uuid NOT NULL REFERENCES "providers" ("id") ON DELETE RESTRICT,
    "owner_user_id" uuid NOT NULL REFERENCES "users" ("id") ON DELETE RESTRICT,
    "display_name" text NOT NULL CHECK (length("display_name") BETWEEN 1 AND 255),
    "account_email" text CHECK ("account_email" IS NULL OR length("account_email") <= 254),
    "external_account_id" text NOT NULL CHECK (length("external_account_id") BETWEEN 1 AND 512),
    "settings" jsonb,
    "status" text NOT NULL DEFAULT 'pending_auth'
        CHECK ("status" IN ('pending_auth', 'active', 'expired', 'revoked', 'error')),
    "last_synced_at" timestamptz,
    "deleted_at" timestamptz,
    "created_at" timestamptz NOT NULL DEFAULT now(),
    "updated_at" timestamptz NOT NULL DEFAULT now(),
    "category_epoch" uuid NOT NULL DEFAULT gen_random_uuid(),
    -- Reconnecting changes the epoch but preserves the pause.
    "category_paused" boolean NOT NULL DEFAULT false,
    "category_control" bigint NOT NULL DEFAULT 0,
    CONSTRAINT "uq_storage_accounts_workspace_provider_external" UNIQUE ("workspace_id", "provider_id", "external_account_id"),
    -- the account must belong to a workspace of the carried organization
    CONSTRAINT "fk_storage_accounts_workspace" FOREIGN KEY ("workspace_id", "organization_id")
        REFERENCES "workspaces" ("id", "organization_id") ON DELETE CASCADE
);

CREATE INDEX "idx_storage_accounts_organization_id" ON "storage_accounts" ("organization_id");
CREATE INDEX "idx_storage_accounts_provider_id" ON "storage_accounts" ("provider_id");
CREATE INDEX "idx_storage_accounts_owner_user_id" ON "storage_accounts" ("owner_user_id");
