-- Independent of category_epoch, so reconnecting cannot clear a pause.
ALTER TABLE storage_accounts
    ADD COLUMN category_paused boolean NOT NULL DEFAULT false,
    ADD COLUMN category_control bigint NOT NULL DEFAULT 0;
ALTER TABLE category_scans ADD COLUMN requested boolean NOT NULL DEFAULT false;
ALTER TABLE category_drive_scans ADD COLUMN requested boolean NOT NULL DEFAULT false;

CREATE TABLE category_history (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    account_id uuid NOT NULL REFERENCES storage_accounts ON DELETE CASCADE,
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    action text NOT NULL CHECK (action IN ('pause','resume','sync','retry','reindex','indexed','warning','failed')),
    reason text NOT NULL DEFAULT '' CHECK (reason IN ('','quota','timeout','denied','unavailable','partial')),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX category_history_recent ON category_history(account_id,id DESC);
CREATE INDEX category_history_workspace ON category_history(workspace_id,id DESC);

-- Aggregate the root, membership discovery and all shared drives identically
-- for the live monitor and terminal history events. Never read file rows.
CREATE VIEW category_monitor AS
SELECT s.account_id, greatest(s.updated_at,d.updated_at) AS updated_at,
    CASE WHEN s.failure<>'' AND NOT s.indexed THEN 'failed'
         WHEN s.failure<>'' OR s.partial OR d.failure IS NOT NULL THEN 'warning'
         WHEN NOT s.indexed OR s.requested OR d.pending THEN 'indexing'
         ELSE 'indexed' END AS status,
    coalesce(nullif(s.failure,''),d.failure,CASE WHEN s.partial THEN 'partial' ELSE '' END) AS reason
FROM category_scans s
LEFT JOIN LATERAL (
    SELECT max(updated_at) AS updated_at, min(nullif(failure,'')) AS failure,
           bool_or(NOT indexed OR requested) AS pending
    FROM category_drive_scans WHERE account_id=s.account_id
) d ON true;
