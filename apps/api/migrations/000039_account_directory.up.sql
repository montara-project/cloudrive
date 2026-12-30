CREATE TABLE IF NOT EXISTS account_directory_preferences (
    workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    preferences jsonb NOT NULL,
    PRIMARY KEY (workspace_id, user_id)
);
