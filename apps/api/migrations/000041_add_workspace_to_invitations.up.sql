ALTER TABLE "organization_invitations"
    ADD COLUMN "workspace_id" uuid,
    ADD COLUMN "workspace_role" text CHECK ("workspace_role" IN ('admin', 'member', 'viewer')),
    ADD CONSTRAINT "ck_organization_invitations_workspace_pair"
        CHECK (("workspace_id" IS NULL) = ("workspace_role" IS NULL)),
    -- the workspace must belong to the organization carrying the invitation,
    -- mirroring workspace_members
    ADD CONSTRAINT "fk_organization_invitations_workspace"
        FOREIGN KEY ("workspace_id", "organization_id")
        REFERENCES "workspaces" ("id", "organization_id") ON DELETE CASCADE;
