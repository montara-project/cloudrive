-- At most one row per workspace and UTC day. Later measurements replace the
-- day's row, and the writer keeps 30 days, so the table stays bounded.
CREATE TABLE category_storage_samples (
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    day date NOT NULL,
    measured_at timestamptz NOT NULL,
    entries bigint NOT NULL CHECK (entries >= 0),
    unique_files bigint NOT NULL CHECK (unique_files BETWEEN 0 AND entries),
    estimated_bytes bigint NOT NULL CHECK (estimated_bytes >= 0),
    PRIMARY KEY (workspace_id, day)
);
