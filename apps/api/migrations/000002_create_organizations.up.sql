CREATE TABLE "organizations" (
    "id" uuid PRIMARY KEY DEFAULT uuidv7(),
    "name" text NOT NULL CHECK (length("name") BETWEEN 1 AND 255),
    "slug" text NOT NULL UNIQUE CHECK (length("slug") BETWEEN 1 AND 255),
    "logo" text,
    "created_by" uuid NOT NULL REFERENCES "users" ("id"),
    "deleted_at" timestamptz,
    "created_at" timestamptz NOT NULL DEFAULT now(),
    "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX "idx_organizations_created_by" ON "organizations" ("created_by");
