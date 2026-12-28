DROP TRIGGER reset_storage_capacity ON storage_accounts;
DROP FUNCTION reset_storage_capacity();
DROP FUNCTION storage_capacity_reserve(uuid, text);
DROP TABLE storage_capacity_holds;
DROP TABLE storage_capacity_samples;
DROP TABLE storage_capacity_accounts;
