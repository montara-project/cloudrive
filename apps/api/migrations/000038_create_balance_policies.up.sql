-- Automation only creates proposals. A person approves every move.
CREATE TABLE balance_policies (
    account_id uuid PRIMARY KEY REFERENCES storage_accounts ON DELETE CASCADE,
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    enabled boolean NOT NULL,
    interval_hours integer NOT NULL CHECK (interval_hours BETWEEN 6 AND 720),
    trigger_percent integer NOT NULL CHECK (trigger_percent BETWEEN 50 AND 99),
    target_percent integer NOT NULL CHECK (target_percent >= 10 AND target_percent < trigger_percent),
    min_size_bytes bigint NOT NULL CHECK (min_size_bytes >= 1048576),
    min_age_days integer NOT NULL CHECK (min_age_days BETWEEN 0 AND 3650),
    max_items integer NOT NULL CHECK (max_items BETWEEN 1 AND 100),
    destinations uuid[] NOT NULL DEFAULT '{}',
    shared_files text NOT NULL CHECK (shared_files IN ('ownership','copy','skip')),
    -- Scheduled runs use this person's current role.
    updated_by uuid REFERENCES users ON DELETE SET NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    next_at timestamptz NOT NULL DEFAULT now(),
    last_at timestamptz,
    last_result text NOT NULL DEFAULT ''
);
CREATE INDEX balance_policies_due ON balance_policies(next_at) WHERE enabled;
CREATE INDEX balance_policies_workspace ON balance_policies(workspace_id);
