-- A public link that only accepts files for one folder of a pool.
CREATE TABLE upload_links (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    pool_id uuid NOT NULL REFERENCES storage_pools ON DELETE CASCADE,
    folder_id text NOT NULL CHECK (folder_id <> ''),
    name text NOT NULL CHECK (length(name) BETWEEN 1 AND 255),
    token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
    max_files integer NOT NULL CHECK (max_files > 0),
    max_file_size bigint NOT NULL CHECK (max_file_size > 0),
    allowed_types text[] NOT NULL DEFAULT '{}',
    -- Uploads run with this administrator's access.
    created_by uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz,
    CHECK (expires_at > created_at AND expires_at <= created_at + interval '720 hours')
);
CREATE INDEX upload_links_active ON upload_links(pool_id, expires_at) WHERE revoked_at IS NULL;
CREATE INDEX upload_links_workspace ON upload_links(workspace_id);
CREATE INDEX upload_links_creator ON upload_links(created_by);

-- One reserved slot per file. id is also the idempotency key of its upload in
-- storage_pool_uploads, whose state decides whether the slot still counts.
CREATE TABLE upload_link_files (
    id uuid PRIMARY KEY,
    link_id uuid NOT NULL REFERENCES upload_links ON DELETE CASCADE,
    name text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX upload_link_files_link ON upload_link_files(link_id);
