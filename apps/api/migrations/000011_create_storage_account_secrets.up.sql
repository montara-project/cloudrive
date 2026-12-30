CREATE TABLE "storage_account_secrets" (
    "storage_account_id" uuid PRIMARY KEY REFERENCES "storage_accounts" ("id") ON DELETE CASCADE,
    "credentials_encrypted" text NOT NULL CHECK (length("credentials_encrypted") BETWEEN 16 AND 65536),
    "key_id" text NOT NULL,
    "created_at" timestamptz NOT NULL DEFAULT now(),
    "updated_at" timestamptz NOT NULL DEFAULT now()
);
