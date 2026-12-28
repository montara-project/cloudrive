ALTER TABLE providers
    DROP CONSTRAINT providers_protocol_check,
    ADD CONSTRAINT providers_protocol_check
        CHECK (protocol IN ('oauth2_cloud', 's3_compatible', 'webdav', 'ftp', 'smb', 'mega', 'pcloud', 'local'));

-- No accounts could have referenced the removed catalog rows.
INSERT INTO providers (slug, name, protocol, auth_type, capabilities)
SELECT slug, name, slug, 'password',
       '{"versioning":false,"trash":true,"multipart":false,"quota":true,"rename":true,"move":true}'::jsonb
FROM (VALUES ('mega','MEGA'), ('pcloud','pCloud')) AS retired(slug, name)
ON CONFLICT (slug) DO NOTHING;
