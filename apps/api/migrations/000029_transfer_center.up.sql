-- Transfer Center: a durable queue. A job is scanned into items, reviewed,
-- approved, then run under a lease that any API replica can take over.
CREATE TABLE storage_transfer_jobs (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    -- The person whose current role authorizes every step. NULL runs nothing.
    user_id uuid REFERENCES users ON DELETE SET NULL,
    created_by uuid NOT NULL,
    idempotency_key uuid NOT NULL,
    request_hash bytea NOT NULL,
    origin text NOT NULL CHECK (origin IN ('manual','balance')),
    operation text NOT NULL CHECK (operation IN ('copy','move')),
    status text NOT NULL DEFAULT 'scanning' CHECK (status IN
        ('scanning','review','queued','running','paused','completed','completed_with_errors','failed','canceled')),
    reason text NOT NULL DEFAULT '',
    file_conflict text NOT NULL CHECK (file_conflict IN ('ask','skip','rename')),
    folder_conflict text NOT NULL CHECK (folder_conflict IN ('ask','merge','skip','rename')),
    bandwidth_bps bigint CHECK (bandwidth_bps BETWEEN 65536 AND 1073741824),
    source_account_id uuid REFERENCES storage_accounts ON DELETE SET NULL,
    source_epoch uuid NOT NULL,
    source_name text NOT NULL,
    source_provider text NOT NULL,
    dest_account_id uuid REFERENCES storage_accounts ON DELETE SET NULL,
    dest_epoch uuid NOT NULL,
    dest_name text NOT NULL,
    dest_provider text NOT NULL,
    dest_id text NOT NULL DEFAULT '',
    dest_key text NOT NULL DEFAULT '',
    dest_free bigint,
    -- What was selected: [{id,key,folder,size,checksum}]. Read once by the scan.
    selection jsonb NOT NULL,
    -- Bumped by every change to the reviewed plan. Approval names it.
    plan integer NOT NULL DEFAULT 0,
    -- A person approved exactly these source versions before the scan.
    auto_approve boolean NOT NULL DEFAULT false,
    max_bytes bigint NOT NULL DEFAULT 0,
    approved_by uuid,
    bytes_per_second bigint NOT NULL DEFAULT 0,
    attempts integer NOT NULL DEFAULT 0,
    next_at timestamptz NOT NULL DEFAULT '-infinity',
    lease uuid,
    lease_until timestamptz NOT NULL DEFAULT '-infinity',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    started_at timestamptz,
    finished_at timestamptz,
    CHECK (source_account_id <> dest_account_id),
    CHECK (status NOT IN ('queued','running') OR approved_by IS NOT NULL),
    UNIQUE (workspace_id, user_id, idempotency_key)
);
CREATE INDEX storage_transfer_jobs_list ON storage_transfer_jobs(workspace_id, id DESC);
CREATE INDEX storage_transfer_jobs_due ON storage_transfer_jobs(next_at) WHERE status IN ('scanning','queued','running','canceled');

CREATE TABLE storage_transfer_items (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    job_id uuid NOT NULL REFERENCES storage_transfer_jobs ON DELETE CASCADE,
    parent_id bigint REFERENCES storage_transfer_items ON DELETE CASCADE,
    -- Tags the destination object, so a restart finds its own result.
    item_key uuid NOT NULL DEFAULT gen_random_uuid(),
    depth integer NOT NULL DEFAULT 0,
    path text NOT NULL,
    source_id text NOT NULL DEFAULT '',
    source_key text NOT NULL DEFAULT '',
    name text NOT NULL DEFAULT '',
    folder boolean NOT NULL,
    size bigint NOT NULL DEFAULT -1,
    version text NOT NULL DEFAULT '',
    checksum text NOT NULL DEFAULT '',
    modified_at timestamptz,
    scanned boolean NOT NULL DEFAULT false,
    unsupported text NOT NULL DEFAULT '',
    conflict text NOT NULL DEFAULT '' CHECK (conflict IN ('','file','folder','type','duplicate')),
    -- The existing destination folder that a merge would use.
    exist_id text NOT NULL DEFAULT '',
    exist_key text NOT NULL DEFAULT '',
    action text NOT NULL DEFAULT 'copy' CHECK (action IN ('copy','ask','merge','rename','skip')),
    target_name text NOT NULL DEFAULT '',
    -- The parent lands in a new folder, so a conflict below it cannot occur.
    moot boolean NOT NULL DEFAULT false,
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','running','verified','done','skipped','failed')),
    reason text NOT NULL DEFAULT '',
    created boolean NOT NULL DEFAULT false,
    dest_id text NOT NULL DEFAULT '',
    dest_key text NOT NULL DEFAULT '',
    dest_version text NOT NULL DEFAULT '',
    dest_checksum text NOT NULL DEFAULT '',
    dest_size bigint NOT NULL DEFAULT -1,
    bytes_done bigint NOT NULL DEFAULT 0,
    checkpoint text NOT NULL DEFAULT '',
    attempts integer NOT NULL DEFAULT 0,
    next_at timestamptz NOT NULL DEFAULT '-infinity',
    -- A source may only be trashed when its verified copy is recorded.
    CHECK (status <> 'verified' OR created),
    UNIQUE (job_id, source_id, source_key)
);
CREATE INDEX storage_transfer_items_work ON storage_transfer_items(job_id, status, id);
CREATE INDEX storage_transfer_items_parent ON storage_transfer_items(parent_id);
