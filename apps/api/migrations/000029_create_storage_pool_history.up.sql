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
