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
    proof text NOT NULL DEFAULT '',
    restored_at timestamptz,
    undo_of bigint REFERENCES storage_transfer_items ON DELETE SET NULL,
    shared_with text NOT NULL DEFAULT '',
    -- A source may only be trashed when its verified copy is recorded.
    CHECK (status <> 'verified' OR created),
    UNIQUE (job_id, source_id, source_key)
);
CREATE INDEX storage_transfer_items_work ON storage_transfer_items(job_id, status, id);
CREATE INDEX storage_transfer_items_parent ON storage_transfer_items(parent_id);
CREATE INDEX storage_transfer_items_undo ON storage_transfer_items(undo_of, id DESC) WHERE undo_of IS NOT NULL;
