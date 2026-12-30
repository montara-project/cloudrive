-- Empty drive_id is the paginated membership listing. Its generation
-- marks the drives seen so far. Only the final page may retire absentees.
CREATE TABLE category_drive_scans (
    account_id uuid REFERENCES category_scans ON DELETE CASCADE,
    drive_id text NOT NULL,
    drive_name text NOT NULL DEFAULT '',
    seen uuid,
    generation uuid NOT NULL DEFAULT gen_random_uuid(),
    checkpoint bytea,
    indexed boolean NOT NULL DEFAULT false,
    failure text NOT NULL DEFAULT '',
    updated_at timestamptz NOT NULL DEFAULT now(),
    next_at timestamptz NOT NULL DEFAULT now(),
    page_token text NOT NULL DEFAULT '',
    requested boolean NOT NULL DEFAULT false,
    PRIMARY KEY(account_id,drive_id)
);
CREATE INDEX category_drive_due ON category_drive_scans(account_id,next_at);
