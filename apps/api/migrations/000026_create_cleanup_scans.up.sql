-- One resumable listing per Google account. Only files the account owns are
-- stored. The epoch ties rows to the account configuration they came from.
CREATE TABLE cleanup_scans (
    account_id uuid PRIMARY KEY REFERENCES storage_accounts ON DELETE CASCADE,
    epoch uuid NOT NULL,
    generation uuid NOT NULL,
    revision bigint NOT NULL DEFAULT 0,
    root_id text NOT NULL DEFAULT '',
    page_token text NOT NULL DEFAULT '',
    running boolean NOT NULL DEFAULT true,
    partial boolean NOT NULL DEFAULT false,
    failure text NOT NULL DEFAULT '' CHECK (failure IN ('','timeout','quota','denied','unavailable')),
    files bigint NOT NULL DEFAULT 0,
    next_at timestamptz NOT NULL DEFAULT now(),
    started_at timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz
);

-- scoped is false until a file is proven to be below a configured root folder.
CREATE TABLE cleanup_items (
    account_id uuid NOT NULL REFERENCES cleanup_scans ON DELETE CASCADE,
    file_id text COLLATE "C" NOT NULL,
    generation uuid NOT NULL,
    name text NOT NULL,
    mime_type text NOT NULL,
    size_bytes bigint,
    quota_bytes bigint NOT NULL CHECK (quota_bytes >= 0),
    md5 text NOT NULL,
    sha256 text NOT NULL,
    parent_id text NOT NULL,
    target_id text NOT NULL,
    created_at timestamptz NOT NULL,
    modified_at timestamptz NOT NULL,
    shared boolean NOT NULL,
    trashed boolean NOT NULL,
    explicitly_trashed boolean NOT NULL,
    version text NOT NULL,
    scoped boolean NOT NULL,
    PRIMARY KEY (account_id, file_id)
);
CREATE INDEX cleanup_items_file ON cleanup_items(file_id);
CREATE INDEX cleanup_items_parent ON cleanup_items(account_id, parent_id);
CREATE INDEX cleanup_items_quota ON cleanup_items(account_id, quota_bytes);
CREATE INDEX cleanup_items_content ON cleanup_items(md5, sha256, size_bytes) WHERE md5 <> '' AND NOT trashed;
