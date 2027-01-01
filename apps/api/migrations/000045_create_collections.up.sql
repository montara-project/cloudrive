-- A named group of files from any account in the workspace. Items only point
-- at files; nothing is moved or copied at the provider.
CREATE TABLE collections (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    name text NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
    created_by uuid REFERENCES users ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX collections_workspace_name ON collections(workspace_id, lower(name));
CREATE INDEX collections_creator ON collections(created_by);

CREATE TABLE collection_items (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    collection_id uuid NOT NULL REFERENCES collections ON DELETE CASCADE,
    account_id uuid NOT NULL REFERENCES storage_accounts ON DELETE CASCADE,
    -- Google files have an ID. Other accounts only have a path.
    file_id text NOT NULL DEFAULT '' CHECK (length(file_id) <= 1024),
    key text NOT NULL DEFAULT '' CHECK (length(key) <= 4096),
    -- What the file looked like when it was added.
    name text NOT NULL CHECK (length(name) BETWEEN 1 AND 1024),
    mime_type text NOT NULL DEFAULT '' CHECK (length(mime_type) <= 255),
    size_bytes bigint CHECK (size_bytes >= 0),
    is_folder boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (file_id <> '' OR key <> '')
);
-- The hash keeps long paths below the index row limit.
CREATE UNIQUE INDEX collection_items_file ON collection_items
    (collection_id, account_id, md5(CASE WHEN file_id <> '' THEN 'id:' || file_id ELSE 'key:' || key END));
CREATE INDEX collection_items_account ON collection_items(account_id);
