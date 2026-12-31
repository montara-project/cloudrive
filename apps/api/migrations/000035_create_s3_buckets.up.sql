CREATE TABLE "s3_buckets" (
    "id" uuid PRIMARY KEY DEFAULT uuidv7(),
    "organization_id" uuid NOT NULL,
    "workspace_id" uuid NOT NULL,
    "name" text NOT NULL UNIQUE CHECK ("name" ~ '^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$'),
    "storage_account_id" uuid REFERENCES "storage_accounts" ("id") ON DELETE RESTRICT,
    "root_prefix" text NOT NULL DEFAULT '' CHECK ("root_prefix" = '' OR "root_prefix" ~ '^[^/].*/$'),
    "created_by" uuid NOT NULL REFERENCES "users" ("id") ON DELETE RESTRICT,
    "created_at" timestamptz NOT NULL DEFAULT now(),
    "updated_at" timestamptz NOT NULL DEFAULT now(),
    "virtual_pool_id" uuid REFERENCES virtual_pools,
    "shared_pool_id" uuid REFERENCES storage_pools,
    CONSTRAINT s3_buckets_destination CHECK (num_nonnulls(storage_account_id, virtual_pool_id, shared_pool_id) = 1),
    -- the bucket must belong to a workspace of the carried organization
    CONSTRAINT "fk_s3_buckets_workspace" FOREIGN KEY ("workspace_id", "organization_id")
        REFERENCES "workspaces" ("id", "organization_id") ON DELETE CASCADE
);

CREATE INDEX "idx_s3_buckets_organization_id" ON "s3_buckets" ("organization_id");
CREATE INDEX "idx_s3_buckets_workspace_id" ON "s3_buckets" ("workspace_id");
CREATE INDEX "idx_s3_buckets_storage_account_id" ON "s3_buckets" ("storage_account_id");
CREATE INDEX idx_s3_buckets_virtual_pool_id ON s3_buckets(virtual_pool_id);
CREATE INDEX idx_s3_buckets_shared_pool_id ON s3_buckets(shared_pool_id);
