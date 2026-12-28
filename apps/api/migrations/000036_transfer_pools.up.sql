-- Transfers into a pool. Finished history must not keep a pool alive, so these
-- become NULL with it; a job that is still open then fails and keeps its source.
ALTER TABLE storage_transfer_jobs ADD COLUMN dest_virtual_pool_id uuid REFERENCES virtual_pools ON DELETE SET NULL,
    ADD COLUMN dest_shared_pool_id uuid REFERENCES storage_pools ON DELETE SET NULL,
    ADD CONSTRAINT storage_transfer_jobs_dest_check CHECK (num_nonnulls(dest_account_id,dest_virtual_pool_id,dest_shared_pool_id)<=1);
CREATE INDEX storage_transfer_jobs_virtual_pool ON storage_transfer_jobs(dest_virtual_pool_id) WHERE dest_virtual_pool_id IS NOT NULL;
CREATE INDEX storage_transfer_jobs_shared_pool ON storage_transfer_jobs(dest_shared_pool_id) WHERE dest_shared_pool_id IS NOT NULL;
