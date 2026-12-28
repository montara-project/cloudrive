-- A bucket points at exactly one account, virtual pool or shared Google folder.
-- The pool keys have no delete action: a pool that a bucket uses cannot be
-- deleted, while deleting a whole workspace still works.
ALTER TABLE s3_buckets
    ALTER COLUMN storage_account_id DROP NOT NULL,
    ADD COLUMN virtual_pool_id uuid REFERENCES virtual_pools,
    ADD COLUMN shared_pool_id uuid REFERENCES storage_pools,
    ADD CONSTRAINT s3_buckets_destination CHECK (num_nonnulls(storage_account_id, virtual_pool_id, shared_pool_id) = 1);
CREATE INDEX idx_s3_buckets_virtual_pool_id ON s3_buckets(virtual_pool_id);
CREATE INDEX idx_s3_buckets_shared_pool_id ON s3_buckets(shared_pool_id);

-- Set only for writes by key (gateway, transfers): the older files with the
-- same name that this version replaces. Such a file is hidden from key reads
-- until its upload completes, and hides the files it replaces from then on.
ALTER TABLE storage_pool_uploads ADD COLUMN replaces text[];
CREATE INDEX storage_pool_uploads_versions ON storage_pool_uploads(file_id) WHERE replaces IS NOT NULL;
