-- One-time codes of the connect flow (docs/connect.md). Rows live for minutes,
-- so the foreign keys need no index of their own.
CREATE TABLE IF NOT EXISTS "connect_grants" (
    "code_hash" bytea PRIMARY KEY CHECK (octet_length("code_hash") = 32),
    "client_id" text NOT NULL CHECK (length("client_id") BETWEEN 1 AND 64),
    "redirect_uri" text NOT NULL CHECK (length("redirect_uri") BETWEEN 1 AND 2048),
    "code_challenge" text NOT NULL CHECK (length("code_challenge") = 43),
    "user_id" uuid NOT NULL REFERENCES "users" ("id") ON DELETE CASCADE,
    "workspace_id" uuid NOT NULL REFERENCES "workspaces" ("id") ON DELETE CASCADE,
    "storage_account_id" uuid NOT NULL REFERENCES "storage_accounts" ("id") ON DELETE CASCADE,
    "expires_at" timestamptz NOT NULL
);
