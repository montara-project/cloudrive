CREATE TABLE "workspace_members" (
    "id" uuid PRIMARY KEY DEFAULT uuidv7(),
    "workspace_id" uuid NOT NULL,
    "organization_id" uuid NOT NULL,
    "user_id" uuid NOT NULL,
    "role" text NOT NULL DEFAULT 'member' CHECK ("role" IN ('admin', 'member', 'viewer')),
    "created_at" timestamptz NOT NULL DEFAULT now(),
    "updated_at" timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT "uq_workspace_members_workspace_user" UNIQUE ("workspace_id", "user_id"),
    -- the workspace must belong to the organization carried on this row
    CONSTRAINT "fk_workspace_members_workspace" FOREIGN KEY ("workspace_id", "organization_id")
        REFERENCES "workspaces" ("id", "organization_id") ON DELETE CASCADE,
    -- the user must be a member of that organization; leaving the organization
    -- cascades the user out of every workspace of that organization
    CONSTRAINT "fk_workspace_members_org_member" FOREIGN KEY ("organization_id", "user_id")
        REFERENCES "organization_members" ("organization_id", "user_id") ON DELETE CASCADE
);

CREATE INDEX "idx_workspace_members_organization_id" ON "workspace_members" ("organization_id");
CREATE INDEX "idx_workspace_members_user_id" ON "workspace_members" ("user_id");
