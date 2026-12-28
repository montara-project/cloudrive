DROP TRIGGER reset_vault_categories ON storage_account_secrets;
DROP FUNCTION reset_vault_categories();
DROP TRIGGER reset_provider_categories ON providers;
DROP FUNCTION reset_provider_categories();
DROP TRIGGER reset_category_scan ON storage_accounts;
DROP FUNCTION reset_category_scan();
DROP TABLE category_files;
DROP TABLE category_scans;
ALTER TABLE storage_accounts DROP COLUMN category_epoch;
