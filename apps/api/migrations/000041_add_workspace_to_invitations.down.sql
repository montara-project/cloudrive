ALTER TABLE "organization_invitations"
    DROP CONSTRAINT "fk_organization_invitations_workspace",
    DROP CONSTRAINT "ck_organization_invitations_workspace_pair",
    DROP COLUMN "workspace_role",
    DROP COLUMN "workspace_id";
