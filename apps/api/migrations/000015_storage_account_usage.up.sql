CREATE TABLE IF NOT EXISTS storage_account_usage (
    storage_account_id uuid PRIMARY KEY REFERENCES storage_accounts (id) ON DELETE CASCADE,
    used_bytes bigint NOT NULL CHECK (used_bytes >= 0),
    total_bytes bigint CHECK (total_bytes IS NULL OR total_bytes > 0),
    partial boolean NOT NULL DEFAULT false,
    quota_group text,
    checked_at timestamptz NOT NULL DEFAULT now()
);

-- Local and S3 credential rotations can change the source while touching
-- only updated_at. OAuth token renewal keeps the same external identity.
CREATE FUNCTION invalidate_storage_account_usage() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.deleted_at IS DISTINCT FROM OLD.deleted_at
       OR NEW.provider_id <> OLD.provider_id
       OR NEW.external_account_id <> OLD.external_account_id
       OR NEW.workspace_id <> OLD.workspace_id
       OR NEW.settings IS DISTINCT FROM OLD.settings
       OR EXISTS (SELECT FROM providers WHERE id = NEW.provider_id AND protocol IN ('local', 's3_compatible'))
    THEN
        DELETE FROM storage_account_usage WHERE storage_account_id = NEW.id;
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER invalidate_storage_account_usage AFTER UPDATE ON storage_accounts
    FOR EACH ROW EXECUTE FUNCTION invalidate_storage_account_usage();
