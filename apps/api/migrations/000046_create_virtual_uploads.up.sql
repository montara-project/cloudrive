-- Browser sessions wrap the multipart uploads owned by migration 000033.
CREATE TABLE virtual_upload_sessions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    pool_id uuid NOT NULL REFERENCES virtual_pools ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    idempotency_key uuid NOT NULL,
    key text COLLATE "C" NOT NULL CHECK (octet_length(key) BETWEEN 1 AND 1024),
    upload_id uuid NOT NULL UNIQUE,
    size bigint NOT NULL CHECK (size >= 0),
    sent bigint NOT NULL DEFAULT 0 CHECK (sent BETWEEN 0 AND size),
    parts jsonb NOT NULL DEFAULT '[]',
    replace_existing boolean NOT NULL,
    state text NOT NULL DEFAULT 'uploading' CHECK (state IN ('uploading','completed','canceled')),
    lease uuid,
    lease_until timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (pool_id, user_id, idempotency_key)
);
CREATE INDEX virtual_session_workspace ON virtual_upload_sessions(workspace_id);
CREATE INDEX virtual_session_user ON virtual_upload_sessions(user_id);
CREATE INDEX virtual_session_age ON virtual_upload_sessions(updated_at);
