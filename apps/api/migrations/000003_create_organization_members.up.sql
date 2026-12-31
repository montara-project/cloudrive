CREATE TABLE "organization_members" (
    "id" uuid PRIMARY KEY DEFAULT uuidv7(),
    "organization_id" uuid NOT NULL REFERENCES "organizations" ("id") ON DELETE CASCADE,
    "user_id" uuid NOT NULL REFERENCES "users" ("id") ON DELETE CASCADE,
    "role" text NOT NULL DEFAULT 'member' CHECK ("role" IN ('owner', 'admin', 'member')),
    "created_at" timestamptz NOT NULL DEFAULT now(),
    "updated_at" timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT "uq_organization_members_org_user" UNIQUE ("organization_id", "user_id")
);

CREATE INDEX "idx_organization_members_user_id" ON "organization_members" ("user_id");

-- exactly one owner per organization
CREATE UNIQUE INDEX "uq_organization_members_owner"
    ON "organization_members" ("organization_id") WHERE "role" = 'owner';
