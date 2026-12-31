CREATE TABLE storage_pool_disabled (
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    folder_id text NOT NULL,
    name text NOT NULL CHECK (length(name) BETWEEN 1 AND 255),
    disabled_by uuid REFERENCES users ON DELETE SET NULL,
    disabled_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (workspace_id, folder_id)
);
