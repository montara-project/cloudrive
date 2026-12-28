-- A virtual pool spreads files over accounts of any provider. Whatever records
-- bytes on an account references the member row without a delete action, so a
-- member, its account and its pool can only be deleted while they hold nothing.
CREATE TABLE virtual_pools (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    name text NOT NULL CHECK (length(name) BETWEEN 1 AND 255),
    policy text NOT NULL DEFAULT 'priority' CHECK (policy IN ('priority','most_free','round_robin','rules')),
    rules jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(rules)='array'),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX virtual_pools_name ON virtual_pools(workspace_id, lower(name));

CREATE TABLE virtual_pool_members (
    pool_id uuid NOT NULL REFERENCES virtual_pools ON DELETE CASCADE,
    account_id uuid NOT NULL REFERENCES storage_accounts ON DELETE CASCADE,
    priority integer NOT NULL DEFAULT 0 CHECK (priority >= 0),
    reserve_bytes bigint NOT NULL DEFAULT 0 CHECK (reserve_bytes BETWEEN 0 AND 5497558138880),
    limit_bytes bigint CHECK (limit_bytes > 0),
    PRIMARY KEY (pool_id, account_id)
);
CREATE INDEX virtual_pool_member_account ON virtual_pool_members(account_id);
