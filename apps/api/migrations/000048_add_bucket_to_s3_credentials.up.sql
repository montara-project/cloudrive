-- IF NOT EXISTS: early dev databases ran this as 42 (README, Database upgrades).

-- NULL: the key opens every bucket of the workspace. SET NULL on delete would
-- turn a limited key into such a key, so the key goes with its bucket.
ALTER TABLE "s3_credentials"
    ADD COLUMN IF NOT EXISTS "bucket_id" uuid REFERENCES "s3_buckets" ("id") ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS "idx_s3_credentials_bucket_id" ON "s3_credentials" ("bucket_id") WHERE "bucket_id" IS NOT NULL;
