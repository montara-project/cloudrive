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

-- When each folder was last listed. Orders concurrent scans.
CREATE TABLE storage_pool_folders (
    pool_id uuid NOT NULL REFERENCES storage_pools ON DELETE CASCADE,
    folder_id text NOT NULL,
    scanned_at timestamptz NOT NULL,
    partial boolean NOT NULL,
    PRIMARY KEY (pool_id, folder_id)
);

CREATE TABLE storage_pool_files (
    pool_id uuid NOT NULL REFERENCES storage_pools ON DELETE CASCADE,
    file_id text NOT NULL,
    parent_id text NOT NULL,
    name text NOT NULL,
    mime_type text NOT NULL,
    is_folder boolean NOT NULL,
    size_bytes bigint,
    modified_at timestamptz,
    owner_permission_id text NOT NULL,
    owner_name text NOT NULL,
    owner_email text NOT NULL,
    PRIMARY KEY (pool_id, file_id)
);
CREATE INDEX storage_pool_children ON storage_pool_files(pool_id, parent_id);

-- A file is visible only through a member that listed it.
CREATE TABLE storage_pool_access (
    pool_id uuid NOT NULL,
    file_id text NOT NULL,
    account_id uuid NOT NULL,
    can_download boolean NOT NULL,
    PRIMARY KEY (pool_id, file_id, account_id),
    FOREIGN KEY (pool_id, file_id) REFERENCES storage_pool_files ON DELETE CASCADE,
    FOREIGN KEY (pool_id, account_id) REFERENCES storage_pool_members ON DELETE CASCADE
);
CREATE INDEX storage_pool_access_member ON storage_pool_access(pool_id, account_id);

-- pool_id has no foreign key: history outlives the pool.
CREATE TABLE storage_pool_history (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    pool_id uuid NOT NULL,
    pool_name text NOT NULL,
    account_id uuid REFERENCES storage_accounts ON DELETE SET NULL,
    account_name text,
    actor_id uuid REFERENCES users ON DELETE SET NULL,
    action text NOT NULL CHECK (action IN ('created','updated','deleted','member_added','member_removed','health_changed',
        'upload_started','upload_failover','upload_completed','upload_failed','upload_canceled')),
    reason text NOT NULL DEFAULT '' CHECK (reason ~ '^[a-z_]{0,40}$'),
    upload_id uuid,
    file_id text,
    file_name text,
    size_bytes bigint,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX storage_pool_history_workspace ON storage_pool_history(workspace_id, id DESC);
CREATE INDEX storage_pool_history_pool ON storage_pool_history(pool_id, id DESC);
CREATE INDEX storage_pool_history_account ON storage_pool_history(account_id);
CREATE INDEX storage_pool_history_actor ON storage_pool_history(actor_id);
