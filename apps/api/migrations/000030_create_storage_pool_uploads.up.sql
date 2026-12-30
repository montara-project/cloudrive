-- One row per smart upload: resumable state, capacity reservation and
-- idempotency record. session is a sealed Google session URI.
CREATE TABLE storage_pool_uploads (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    pool_id uuid NOT NULL REFERENCES storage_pools ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    idempotency_key uuid NOT NULL,
    request_hash bytea NOT NULL,
    folder_id text NOT NULL,
    name text NOT NULL,
    size bigint NOT NULL CHECK (size >= 0),
    mime_type text NOT NULL,
    state text NOT NULL DEFAULT 'uploading' CHECK (state IN ('uploading','completed','canceled','failed')),
    reason text NOT NULL DEFAULT '',
    account_id uuid REFERENCES storage_accounts ON DELETE SET NULL,
    account_epoch uuid,
    account_name text NOT NULL DEFAULT '',
    account_email text NOT NULL DEFAULT '',
    identity text NOT NULL DEFAULT '',
    tried jsonb NOT NULL DEFAULT '[]',
    failovers integer NOT NULL DEFAULT 0,
    session text NOT NULL DEFAULT '',
    file_id text NOT NULL DEFAULT '',
    sent bigint NOT NULL DEFAULT 0 CHECK (sent BETWEEN 0 AND size),
    hash_state bytea,
    -- Set before the last byte leaves. From then on the file may exist.
    final_md5 text NOT NULL DEFAULT '',
    -- A chunk was sent without a recorded answer.
    pending boolean NOT NULL DEFAULT false,
    lease uuid,
    lease_until timestamptz NOT NULL DEFAULT '-infinity',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz,
    -- Key reads hide these earlier versions once this upload completes.
    replaces text[],
    UNIQUE (pool_id, user_id, idempotency_key)
);
CREATE INDEX storage_pool_uploads_active ON storage_pool_uploads(updated_at) WHERE state='uploading';
-- Space checks read recently finished uploads while they hold a global lock.
CREATE INDEX storage_pool_uploads_finished ON storage_pool_uploads(finished_at) WHERE finished_at IS NOT NULL;
CREATE INDEX storage_pool_uploads_identity ON storage_pool_uploads(identity,finished_at);
CREATE INDEX storage_pool_uploads_versions ON storage_pool_uploads(file_id) WHERE replaces IS NOT NULL;
