-- Files of a virtual pool. A file is an index row plus the provider files
-- (blobs) that hold its bytes. No provider file exists without a row here.

-- One row per blob that exists or may exist at a provider. The id is also the
-- capacity hold id. It counts pool bytes per account and pins the member.
CREATE TABLE virtual_placements (
    id uuid PRIMARY KEY,
    pool_id uuid NOT NULL,
    account_id uuid NOT NULL,
    bytes bigint NOT NULL CHECK (bytes >= 0),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    -- Checked at the end of the statement: a used member cannot be removed.
    FOREIGN KEY (pool_id, account_id) REFERENCES virtual_pool_members (pool_id, account_id)
);
CREATE INDEX virtual_placement_use ON virtual_placements(pool_id, account_id);

-- Round robin: the account that got the last blob.
CREATE TABLE virtual_rotations (
    pool_id uuid PRIMARY KEY REFERENCES virtual_pools ON DELETE CASCADE,
    account_id uuid NOT NULL
);

CREATE TABLE virtual_objects (
    id uuid PRIMARY KEY, -- one version of the content, new on every write
    pool_id uuid NOT NULL REFERENCES virtual_pools,
    key text COLLATE "C" NOT NULL CHECK (octet_length(key) BETWEEN 1 AND 1024),
    size bigint NOT NULL CHECK (size >= 0),
    etag text NOT NULL,
    content_type text NOT NULL,
    token uuid, -- recognizes a repeated create
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (pool_id, key)
);

-- object_id is set once the upload is complete, so that Complete can be repeated.
CREATE TABLE virtual_uploads (
    id uuid PRIMARY KEY,
    pool_id uuid NOT NULL REFERENCES virtual_pools ON DELETE CASCADE,
    key text COLLATE "C" NOT NULL CHECK (octet_length(key) BETWEEN 1 AND 1024),
    content_type text NOT NULL,
    object_id uuid,
    etag text NOT NULL DEFAULT '',
    size bigint NOT NULL DEFAULT 0,
    completed_at timestamptz,
    expires_at timestamptz NOT NULL DEFAULT clock_timestamp() + interval '7 days'
);
CREATE INDEX virtual_upload_expiry ON virtual_uploads(expires_at);
CREATE INDEX virtual_upload_pool ON virtual_uploads(pool_id);

-- writing: bytes may or may not have arrived. stored: verified and in use.
-- deleting: nothing uses it, remove it at the provider and then this row.
CREATE TABLE virtual_blobs (
    -- Deferred: both rows are written and removed in one transaction.
    id uuid PRIMARY KEY REFERENCES virtual_placements DEFERRABLE INITIALLY DEFERRED,
    pool_id uuid NOT NULL,
    account_id uuid NOT NULL,
    owner text NOT NULL, -- the storage location at the time of the write
    size bigint NOT NULL CHECK (size >= 0),
    state text NOT NULL DEFAULT 'writing' CHECK (state IN ('writing','stored','deleting')),
    object_id uuid REFERENCES virtual_objects,
    upload_id uuid REFERENCES virtual_uploads,
    part integer NOT NULL DEFAULT 1 CHECK (part BETWEEN 1 AND 10000),
    etag text NOT NULL DEFAULT '',
    retry_at timestamptz NOT NULL,
    attempts integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    CHECK ((state='stored') = (object_id IS NOT NULL OR upload_id IS NOT NULL)),
    CHECK (object_id IS NULL OR upload_id IS NULL)
);
CREATE UNIQUE INDEX virtual_blob_object ON virtual_blobs(object_id, part) WHERE object_id IS NOT NULL;
CREATE UNIQUE INDEX virtual_blob_upload ON virtual_blobs(upload_id, part) WHERE upload_id IS NOT NULL;
CREATE INDEX virtual_blob_due ON virtual_blobs(retry_at) WHERE state<>'stored';
CREATE INDEX virtual_blob_member ON virtual_blobs(pool_id, account_id);
