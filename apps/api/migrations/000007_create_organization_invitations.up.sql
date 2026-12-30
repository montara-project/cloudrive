CREATE TABLE "organization_invitations" (
    "id" uuid PRIMARY KEY DEFAULT uuidv7(),
    "organization_id" uuid NOT NULL REFERENCES "organizations" ("id") ON DELETE CASCADE,
    "email" text NOT NULL CHECK (length("email") <= 254),
    "role" text NOT NULL DEFAULT 'member' CHECK ("role" IN ('admin', 'member')),
    "status" text NOT NULL DEFAULT 'pending'
        CHECK ("status" IN ('pending', 'accepted', 'rejected', 'revoked', 'expired')),
    "token" text NOT NULL UNIQUE,
    "invited_by" uuid NOT NULL REFERENCES "users" ("id"),
    "expires_at" timestamptz NOT NULL,
    "created_at" timestamptz NOT NULL DEFAULT now(),
    "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX "idx_organization_invitations_organization_id" ON "organization_invitations" ("organization_id");

-- a single pending invitation per email per organization
CREATE UNIQUE INDEX "uq_organization_invitations_pending"
    ON "organization_invitations" ("organization_id", "email") WHERE "status" = 'pending';
