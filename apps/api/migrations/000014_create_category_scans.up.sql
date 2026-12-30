CREATE TABLE category_scans (
    account_id uuid PRIMARY KEY REFERENCES storage_accounts(id) ON DELETE CASCADE,
    revision bigint NOT NULL,
    generation uuid NOT NULL,
    checkpoint bytea,
    indexed boolean NOT NULL,
    failure text NOT NULL CHECK (failure IN ('','timeout','quota','denied','unavailable')),
    partial boolean NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    file_count bigint NOT NULL DEFAULT 0 CHECK (file_count >= 0),
    next_at timestamptz NOT NULL DEFAULT now(),
    page_token text NOT NULL DEFAULT '',
    requested boolean NOT NULL DEFAULT false,
    ancestry boolean NOT NULL DEFAULT true
);

CREATE OR REPLACE FUNCTION reset_category_scan() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF (NEW.workspace_id, NEW.provider_id, NEW.external_account_id, NEW.settings,
        NEW.status, NEW.deleted_at, NEW.category_epoch)
       IS DISTINCT FROM
       (OLD.workspace_id, OLD.provider_id, OLD.external_account_id, OLD.settings,
        OLD.status, OLD.deleted_at, OLD.category_epoch)
    THEN
        NEW.category_epoch := gen_random_uuid();
        DELETE FROM category_scans WHERE account_id = OLD.id;
    END IF;
    RETURN NEW;
END
$$;
CREATE TRIGGER reset_category_scan BEFORE UPDATE ON storage_accounts
    FOR EACH ROW EXECUTE FUNCTION reset_category_scan();

CREATE OR REPLACE FUNCTION reset_provider_categories() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE storage_accounts SET category_epoch = gen_random_uuid() WHERE provider_id = NEW.id;
    RETURN NEW;
END
$$;
CREATE TRIGGER reset_provider_categories AFTER UPDATE ON providers
    FOR EACH ROW WHEN ((OLD.slug, OLD.protocol, OLD.is_active, OLD.deleted_at)
        IS DISTINCT FROM (NEW.slug, NEW.protocol, NEW.is_active, NEW.deleted_at))
    EXECUTE FUNCTION reset_provider_categories();

-- OAuth refresh preserves the external account. Local and S3 credentials
-- can change the entire tree even if account settings stay identical.
CREATE OR REPLACE FUNCTION reset_vault_categories() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE storage_accounts a SET category_epoch = gen_random_uuid()
    FROM providers p
    WHERE a.id = COALESCE(NEW.storage_account_id, OLD.storage_account_id)
      AND p.id = a.provider_id AND (TG_OP <> 'UPDATE' OR p.protocol <> 'oauth2_cloud');
    RETURN NULL;
END
$$;
CREATE TRIGGER reset_vault_categories AFTER INSERT OR UPDATE OR DELETE ON storage_account_secrets
    FOR EACH ROW EXECUTE FUNCTION reset_vault_categories();
