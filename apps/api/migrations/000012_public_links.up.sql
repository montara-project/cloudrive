CREATE TABLE public_links (
    id uuid PRIMARY KEY,
    workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    account_id uuid NOT NULL REFERENCES storage_accounts(id) ON DELETE CASCADE,
    file_id text NOT NULL CHECK (file_id <> ''),
    file_name text NOT NULL,
    token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
    created_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz,
    CHECK (expires_at > created_at AND expires_at <= created_at + interval '720 hours')
);
CREATE INDEX public_links_active ON public_links(workspace_id, expires_at) WHERE revoked_at IS NULL;
