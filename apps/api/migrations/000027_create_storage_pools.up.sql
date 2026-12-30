CREATE TABLE storage_pools (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    name text NOT NULL CHECK (length(name) BETWEEN 1 AND 255),
    folder_id text NOT NULL,
    folder_name text NOT NULL,
    folder_owner_name text NOT NULL DEFAULT '',
    folder_owner_email text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (workspace_id, folder_id)
);

-- One row per distinct Google identity, so summing rows never counts an
-- alias of the same Google user twice.
CREATE TABLE storage_pool_members (
    pool_id uuid NOT NULL REFERENCES storage_pools ON DELETE CASCADE,
    account_id uuid NOT NULL REFERENCES storage_accounts ON DELETE CASCADE,
    role text NOT NULL CHECK (role IN ('owner','member')),
    permission_id text NOT NULL,
    status text NOT NULL CHECK (status IN ('ok','read_only','denied','missing','quota','unavailable','timeout','identity_changed','owner_changed')),
    total_bytes bigint,
    used_bytes bigint,
    free_bytes bigint,
    checked_at timestamptz NOT NULL,
    PRIMARY KEY (pool_id, account_id),
    UNIQUE (pool_id, permission_id)
);
CREATE UNIQUE INDEX storage_pool_owner ON storage_pool_members(pool_id) WHERE role='owner';
CREATE INDEX storage_pool_member_account ON storage_pool_members(account_id);
