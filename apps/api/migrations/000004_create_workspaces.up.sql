CREATE TABLE "workspaces" (
    "id" uuid PRIMARY KEY DEFAULT uuidv7(),
    "organization_id" uuid NOT NULL REFERENCES "organizations" ("id") ON DELETE CASCADE,
    "name" text NOT NULL CHECK (length("name") BETWEEN 1 AND 255),
    "slug" text NOT NULL CHECK (length("slug") BETWEEN 1 AND 255),
    "description" text,
    "created_by" uuid NOT NULL REFERENCES "users" ("id"),
    "deleted_at" timestamptz,
    "created_at" timestamptz NOT NULL DEFAULT now(),
    "updated_at" timestamptz NOT NULL DEFAULT now(),
    -- Composite keys keep child rows in the same organization.
    CONSTRAINT "uq_workspaces_id_org" UNIQUE ("id", "organization_id"),
    CONSTRAINT "uq_workspaces_org_slug" UNIQUE ("organization_id", "slug")
);

CREATE INDEX "idx_workspaces_created_by" ON "workspaces" ("created_by");
