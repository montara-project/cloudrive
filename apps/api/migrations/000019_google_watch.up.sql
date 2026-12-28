-- Keep only a digest of the callback secret. A retired channel can be
-- stopped asynchronously but cannot wake the scanner during that window.
CREATE TABLE google_watch_channels (
    id uuid PRIMARY KEY,
    account_id uuid NOT NULL REFERENCES storage_accounts(id) ON DELETE CASCADE,
    drive_id text NOT NULL,
    epoch uuid NOT NULL,
    address text NOT NULL,
    token_hash bytea NOT NULL,
    resource_id text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    retired boolean NOT NULL DEFAULT false,
    last_message bigint NOT NULL DEFAULT 0,
    retry_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX google_watch_active ON google_watch_channels(account_id, drive_id) WHERE NOT retired;

-- One bounded lease across API replicas. Failed registrations are delayed
-- per source, while quota cooldown applies to the whole Google client.
CREATE TABLE google_watch_schedule (
    singleton boolean PRIMARY KEY CHECK (singleton),
    pending_id uuid, pending_hash bytea,
    due timestamptz NOT NULL DEFAULT now()
);
INSERT INTO google_watch_schedule(singleton) VALUES (true);
CREATE TABLE google_watch_retries (
    account_id uuid NOT NULL REFERENCES storage_accounts(id) ON DELETE CASCADE,
    drive_id text NOT NULL,
    due timestamptz NOT NULL,
    PRIMARY KEY(account_id, drive_id)
);
