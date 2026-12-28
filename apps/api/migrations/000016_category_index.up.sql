-- A fresh epoch also fences in-flight first pages with no checkpoint yet.
ALTER TABLE storage_accounts ADD COLUMN category_epoch uuid NOT NULL DEFAULT gen_random_uuid();

CREATE TABLE category_scans (
    account_id uuid PRIMARY KEY REFERENCES storage_accounts(id) ON DELETE CASCADE,
    revision bigint NOT NULL,
    generation uuid NOT NULL,
    checkpoint bytea,
    indexed boolean NOT NULL,
    failure text NOT NULL CHECK (failure IN ('','timeout','quota','denied','unavailable')),
    partial boolean NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE category_files (
    account_id uuid NOT NULL REFERENCES category_scans(account_id) ON DELETE CASCADE,
    object_key text COLLATE "C" NOT NULL,
    generation uuid NOT NULL,
    category text NOT NULL,
    search_name text NOT NULL,
    entry jsonb NOT NULL,
    PRIMARY KEY (account_id, object_key)
);
CREATE INDEX category_page ON category_files(account_id, category, object_key);

CREATE FUNCTION reset_category_scan() RETURNS trigger LANGUAGE plpgsql AS $$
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

CREATE FUNCTION reset_provider_categories() RETURNS trigger LANGUAGE plpgsql AS $$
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
CREATE FUNCTION reset_vault_categories() RETURNS trigger LANGUAGE plpgsql AS $$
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
