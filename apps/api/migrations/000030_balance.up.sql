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

CREATE TABLE balance_proposals (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    source_account_id uuid NOT NULL REFERENCES storage_accounts ON DELETE CASCADE,
    source_epoch uuid NOT NULL,
    source_identity text NOT NULL,
    origin text NOT NULL CHECK (origin IN ('manual','schedule')),
    state text NOT NULL DEFAULT 'open' CHECK (state IN ('open','submitted','dismissed','expired')),
    used_bytes bigint NOT NULL,
    total_bytes bigint NOT NULL,
    target_bytes bigint NOT NULL,
    estimated_bytes bigint NOT NULL,
    created_by uuid REFERENCES users ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL DEFAULT now() + interval '72 hours',
    decided_by uuid REFERENCES users ON DELETE SET NULL,
    decided_at timestamptz,
    lease uuid,
    lease_until timestamptz NOT NULL DEFAULT '-infinity'
);
CREATE UNIQUE INDEX balance_proposals_open ON balance_proposals(source_account_id) WHERE state='open';
CREATE INDEX balance_proposals_workspace ON balance_proposals(workspace_id,id DESC);

CREATE TABLE balance_items (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    proposal_id uuid NOT NULL REFERENCES balance_proposals ON DELETE CASCADE,
    file_id text NOT NULL,
    name text NOT NULL,
    size_bytes bigint NOT NULL CHECK (size_bytes > 0),
    md5 text NOT NULL,
    modified_at timestamptz NOT NULL,
    shared boolean NOT NULL,
    destination_account_id uuid REFERENCES storage_accounts ON DELETE SET NULL,
    destination_epoch uuid NOT NULL,
    destination_identity text NOT NULL,
    -- Empty is the destination's My Drive.
    folder_id text NOT NULL DEFAULT '',
    method text NOT NULL CHECK (method IN ('transfer','ownership')),
    state text NOT NULL DEFAULT 'proposed' CHECK (state IN ('proposed','submitting','submitted','skipped')),
    reason text NOT NULL DEFAULT '',
    -- Set once the live check passed. A batch is resubmitted unchanged.
    batch_id uuid,
    version text NOT NULL DEFAULT '',
    job_id uuid,
    UNIQUE (proposal_id,file_id)
);
CREATE INDEX balance_items_file ON balance_items(file_id);

CREATE TABLE balance_ownerships (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    file_id text NOT NULL,
    name text NOT NULL,
    size_bytes bigint NOT NULL CHECK (size_bytes >= 0),
    source_account_id uuid NOT NULL REFERENCES storage_accounts ON DELETE CASCADE,
    source_identity text NOT NULL,
    destination_account_id uuid NOT NULL REFERENCES storage_accounts ON DELETE CASCADE,
    destination_identity text NOT NULL,
    direct boolean NOT NULL,
    -- The destination's role before the offer, restored by a cancel.
    previous_role text NOT NULL,
    state text NOT NULL DEFAULT 'requesting' CHECK (state IN ('requesting','pending','accepting','completed','canceling','canceled','failed')),
    reason text NOT NULL DEFAULT '',
    created_by uuid REFERENCES users ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX balance_ownerships_active ON balance_ownerships(file_id) WHERE state NOT IN ('completed','canceled','failed');
CREATE INDEX balance_ownerships_workspace ON balance_ownerships(workspace_id,id DESC);
CREATE INDEX balance_ownerships_destination ON balance_ownerships(destination_account_id);
