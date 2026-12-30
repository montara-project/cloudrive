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
    operation text NOT NULL CHECK (operation IN ('copy','move','restore')),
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
    undo_of uuid REFERENCES storage_transfer_jobs ON DELETE CASCADE,
    force_move boolean NOT NULL DEFAULT false,
    force_confirmed_by uuid,
    force_confirmed_at timestamptz,
    force_confirmed_plan integer,
    dest_virtual_pool_id uuid REFERENCES virtual_pools ON DELETE SET NULL,
    dest_shared_pool_id uuid REFERENCES storage_pools ON DELETE SET NULL,
    CONSTRAINT storage_transfer_jobs_undo_check CHECK ((operation = 'restore') = (undo_of IS NOT NULL)),
    CONSTRAINT storage_transfer_jobs_force_check CHECK (NOT force_move OR operation = 'move' AND origin = 'manual'
        AND (status NOT IN ('queued','running') OR force_confirmed_plan IS NOT DISTINCT FROM plan
            AND force_confirmed_by IS NOT NULL AND force_confirmed_at IS NOT NULL)),
    CONSTRAINT storage_transfer_jobs_dest_check CHECK (num_nonnulls(dest_account_id,dest_virtual_pool_id,dest_shared_pool_id)<=1),
    CHECK (source_account_id <> dest_account_id),
    CHECK (status NOT IN ('queued','running') OR approved_by IS NOT NULL),
    UNIQUE (workspace_id, user_id, idempotency_key)
);
CREATE INDEX storage_transfer_jobs_list ON storage_transfer_jobs(workspace_id, id DESC);
CREATE INDEX storage_transfer_jobs_due ON storage_transfer_jobs(next_at) WHERE status IN ('scanning','queued','running','canceled');
CREATE INDEX storage_transfer_jobs_undo ON storage_transfer_jobs(undo_of, id DESC) WHERE undo_of IS NOT NULL;
CREATE UNIQUE INDEX storage_transfer_jobs_undo_open ON storage_transfer_jobs(undo_of) WHERE finished_at IS NULL;
CREATE INDEX storage_transfer_jobs_virtual_pool ON storage_transfer_jobs(dest_virtual_pool_id) WHERE dest_virtual_pool_id IS NOT NULL;
CREATE INDEX storage_transfer_jobs_shared_pool ON storage_transfer_jobs(dest_shared_pool_id) WHERE dest_shared_pool_id IS NOT NULL;
