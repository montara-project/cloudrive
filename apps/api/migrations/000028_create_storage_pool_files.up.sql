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
