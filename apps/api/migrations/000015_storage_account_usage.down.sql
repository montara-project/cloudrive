DROP TRIGGER IF EXISTS invalidate_storage_account_usage ON storage_accounts;
DROP FUNCTION IF EXISTS invalidate_storage_account_usage();
DROP TABLE IF EXISTS storage_account_usage;
