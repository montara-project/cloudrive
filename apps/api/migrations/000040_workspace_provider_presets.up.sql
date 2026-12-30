CREATE TABLE IF NOT EXISTS workspace_provider_presets (
    workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    kind text NOT NULL,
    name text NOT NULL,
    endpoint text NOT NULL DEFAULT '',
    region text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (workspace_id, kind, endpoint, region)
);
CREATE UNIQUE INDEX IF NOT EXISTS workspace_provider_names ON workspace_provider_presets(workspace_id, lower(name));
