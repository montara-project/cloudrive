CREATE TABLE drive_uploads (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    account_id uuid NOT NULL REFERENCES storage_accounts ON DELETE CASCADE,
    account_epoch uuid NOT NULL,
    user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    idempotency_key uuid NOT NULL,
    key text NOT NULL,
    file_name text NOT NULL,
    mime_type text NOT NULL,
    size bigint NOT NULL CHECK (size >= 0),
    sent bigint NOT NULL DEFAULT 0 CHECK (sent BETWEEN 0 AND size),
    provider_session text NOT NULL DEFAULT '',
    parts jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(parts) = 'array'),
    state text NOT NULL DEFAULT 'active' CHECK (state IN ('active','done','aborted')),
    lease uuid,
    lease_until timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((lease IS NULL) = (lease_until IS NULL)),
    UNIQUE (workspace_id, account_id, user_id, idempotency_key)
);
CREATE INDEX drive_uploads_account ON drive_uploads(account_id);
CREATE INDEX drive_uploads_user ON drive_uploads(user_id);
CREATE INDEX drive_uploads_expiry ON drive_uploads(updated_at);
