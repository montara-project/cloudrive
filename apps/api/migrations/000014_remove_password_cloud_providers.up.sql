DO $$
BEGIN
    LOCK TABLE providers IN ACCESS EXCLUSIVE MODE;
    -- Include soft-deleted accounts. Never remove a provider that is still referenced.
    IF EXISTS (
        SELECT 1 FROM storage_accounts a JOIN providers p ON p.id = a.provider_id
        WHERE p.protocol IN ('mega', 'pcloud')
    ) THEN
        RAISE EXCEPTION 'Cannot retire MEGA or pCloud while linked accounts exist. Keep the previous release and migrate those accounts first.';
    END IF;

    DELETE FROM providers WHERE slug = protocol AND protocol IN ('mega', 'pcloud');
    ALTER TABLE providers
        DROP CONSTRAINT providers_protocol_check,
        ADD CONSTRAINT providers_protocol_check
            CHECK (protocol IN ('oauth2_cloud', 's3_compatible', 'webdav', 'ftp', 'smb', 'local'));
END
$$;
