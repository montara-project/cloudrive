-- LOCAL/DEV ONLY. Run after provider seeding on an empty test workspace:
-- psql -X -v ON_ERROR_STOP=1 -v ws=<uuid> -f scripts/seed_storage_scale.sql
-- No credentials. Scale 437 is an active Google Drive account.
-- Synthetic shared pools use OneDrive so fixtures without secrets never
-- interfere with Local folder reservation checks.
WITH fixture AS (
 SELECT n, w.id AS ws, w.organization_id, w.created_by, p.id AS provider_id
 FROM workspaces w CROSS JOIN generate_series(1,500) n
 JOIN providers p ON p.slug = CASE n%4 WHEN 0 THEN 'onedrive' WHEN 1 THEN 'google_drive'
                                       WHEN 2 THEN 's3_compatible' ELSE 'dropbox' END
 WHERE w.id=:'ws'::uuid
), inserted AS (
 INSERT INTO storage_accounts
 (workspace_id,organization_id,owner_user_id,provider_id,external_account_id,
  display_name,account_email,status,created_at)
 SELECT ws,organization_id,created_by,provider_id,'scale-'||n,
    CASE WHEN n=1 THEN 'Scale 001 %_\' WHEN n%11=0 THEN 'Shared alias'
         ELSE 'Scale '||lpad(n::text,3,'0') END,
    CASE WHEN n%4 IN (1,3) THEN 'user'||(n%100)||'@example.invalid' END,
    CASE n%50 WHEN 0 THEN 'expired' WHEN 1 THEN 'error' WHEN 2 THEN 'revoked'
              WHEN 3 THEN 'pending_auth' ELSE 'active' END,
    now()-n*interval '1 second'
 FROM fixture
 RETURNING id,substring(external_account_id FROM 7)::int AS n
)
INSERT INTO storage_account_usage(storage_account_id,used_bytes,total_bytes,partial,quota_group,checked_at)
SELECT id,n*1048576,CASE WHEN n%4<>2 THEN 536870912 END,
       n%8=2,CASE WHEN n%4=0 THEN 'fs:'||((n-1)/8) END,
       now()-n*interval '1 minute'
FROM inserted WHERE n%5<>0;
