-- Older code sees an open pool job without a destination account and fails it
-- before any write.
ALTER TABLE storage_transfer_jobs DROP COLUMN dest_virtual_pool_id, DROP COLUMN dest_shared_pool_id;
