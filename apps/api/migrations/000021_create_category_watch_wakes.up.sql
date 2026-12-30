CREATE TABLE category_watch_wakes (
    account_id uuid REFERENCES category_scans ON DELETE CASCADE,
    drive_id text NOT NULL,
    PRIMARY KEY(account_id,drive_id)
);
CREATE VIEW category_watch_sources AS
SELECT s.account_id,s.drive_id,s.page_token FROM (
    SELECT account_id,'' AS drive_id,page_token,failure FROM category_scans
    UNION ALL
    SELECT account_id,drive_id,page_token,failure FROM category_drive_scans WHERE drive_id<>''
) s JOIN storage_accounts a ON a.id=s.account_id JOIN providers p ON p.id=a.provider_id
WHERE p.slug='google_drive' AND a.status='active' AND a.deleted_at IS NULL AND p.is_active AND p.deleted_at IS NULL
  AND COALESCE(a.settings->>'root_folder_id','') IN ('','root') AND s.page_token<>'' AND s.failure<>'denied';
