-- Settings and the last measurement of each account. identity names the
-- owner of the quota: a Google user can be connected more than once.
CREATE TABLE storage_capacity_accounts (
    account_id uuid PRIMARY KEY REFERENCES storage_accounts ON DELETE CASCADE,
    reserve_bytes bigint CHECK (reserve_bytes BETWEEN 0 AND 5497558138880),
    warning_percent integer NOT NULL DEFAULT 80,
    critical_percent integer NOT NULL DEFAULT 90,
    target_percent integer NOT NULL DEFAULT 70,
    identity text NOT NULL DEFAULT '',
    kind text NOT NULL DEFAULT '' CHECK (kind IN ('','personal','organization','unlimited','unverified','filesystem','none')),
    attempted_at timestamptz NOT NULL DEFAULT '-infinity',
    measured_at timestamptz,
    failure text NOT NULL DEFAULT '' CHECK (failure IN ('','denied','quota','timeout','unavailable')),
    CHECK (1 <= target_percent AND target_percent < warning_percent AND warning_percent < critical_percent AND critical_percent <= 100)
);
CREATE INDEX storage_capacity_identity ON storage_capacity_accounts(identity);

-- At most one row per account and UTC day. The sampler keeps 90 days.
CREATE TABLE storage_capacity_samples (
    account_id uuid NOT NULL REFERENCES storage_accounts ON DELETE CASCADE,
    day date NOT NULL,
    measured_at timestamptz NOT NULL,
    total_bytes bigint CHECK (total_bytes >= 0),
    used_bytes bigint NOT NULL CHECK (used_bytes >= 0),
    drive_bytes bigint CHECK (drive_bytes >= 0),
    trash_bytes bigint CHECK (trash_bytes >= 0),
    partial boolean NOT NULL,
    PRIMARY KEY (account_id, day)
);

-- Space promised to writes outside smart pool uploads, which keep their own
-- rows in storage_pool_uploads. Both count against the same identity.
CREATE TABLE storage_capacity_holds (
    id uuid PRIMARY KEY,
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    account_id uuid NOT NULL REFERENCES storage_accounts ON DELETE CASCADE,
    identity text NOT NULL,
    bytes bigint NOT NULL CHECK (bytes BETWEEN 0 AND 5497558138880),
    committing boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    expires_at timestamptz NOT NULL,
    finished_at timestamptz
);
CREATE INDEX storage_capacity_hold_identity ON storage_capacity_holds(identity);

-- The reserve that applies to one account: the largest one among all live
-- accounts of the same identity, because they share one quota. An account
-- without its own value counts with the default of 3 GB for Google.
CREATE FUNCTION storage_capacity_reserve(account uuid, owner text) RETURNS bigint LANGUAGE sql STABLE AS $$
    SELECT coalesce(max(coalesce(c.reserve_bytes,CASE WHEN p.slug='google_drive' THEN 3221225472 ELSE 0 END)),0)
    FROM storage_accounts a JOIN providers p ON p.id=a.provider_id LEFT JOIN storage_capacity_accounts c ON c.account_id=a.id
    WHERE a.id=account OR a.deleted_at IS NULL AND a.id IN (SELECT account_id FROM storage_capacity_accounts WHERE identity=owner AND owner<>'')
$$;

-- History of another storage must not feed a forecast. Settings of an OAuth
-- account hold profile data, so they do not identify its storage.
CREATE FUNCTION reset_storage_capacity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF (NEW.workspace_id,NEW.provider_id,NEW.external_account_id) IS DISTINCT FROM (OLD.workspace_id,OLD.provider_id,OLD.external_account_id)
       OR NEW.settings IS DISTINCT FROM OLD.settings
          AND NOT EXISTS (SELECT FROM providers WHERE id=NEW.provider_id AND protocol='oauth2_cloud')
    THEN
        DELETE FROM storage_capacity_samples WHERE account_id=NEW.id;
        UPDATE storage_capacity_accounts SET identity='',kind='',attempted_at='-infinity',measured_at=NULL,failure='' WHERE account_id=NEW.id;
    END IF;
    RETURN NULL;
END
$$;
CREATE TRIGGER reset_storage_capacity AFTER UPDATE ON storage_accounts
    FOR EACH ROW EXECUTE FUNCTION reset_storage_capacity();
