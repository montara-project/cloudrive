DO $$
BEGIN
    LOCK TABLE "providers" IN ACCESS EXCLUSIVE MODE;
    IF EXISTS (SELECT 1 FROM "providers" WHERE "protocol" IN ('mega', 'pcloud', 'local')) THEN
        RAISE EXCEPTION 'Cannot roll back migration 000013 while providers with protocol mega, pcloud or local exist';
    END IF;
    ALTER TABLE "providers"
        DROP CONSTRAINT "providers_protocol_check",
        ADD CONSTRAINT "providers_protocol_check"
            CHECK ("protocol" IN ('oauth2_cloud', 's3_compatible', 'webdav', 'ftp', 'smb'));
END
$$;
