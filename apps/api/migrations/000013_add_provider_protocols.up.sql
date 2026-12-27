ALTER TABLE "providers"
    DROP CONSTRAINT "providers_protocol_check",
    ADD CONSTRAINT "providers_protocol_check"
        CHECK ("protocol" IN ('oauth2_cloud', 's3_compatible', 'webdav', 'ftp', 'smb', 'mega', 'pcloud', 'local'));
