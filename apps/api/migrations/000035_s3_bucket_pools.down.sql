-- Fails while a bucket points at a pool: remove that bucket mapping first.
ALTER TABLE s3_buckets ALTER COLUMN storage_account_id SET NOT NULL;
ALTER TABLE s3_buckets
    DROP CONSTRAINT s3_buckets_destination,
    DROP COLUMN virtual_pool_id,
    DROP COLUMN shared_pool_id;
DROP INDEX storage_pool_uploads_versions;
ALTER TABLE storage_pool_uploads DROP COLUMN replaces;
