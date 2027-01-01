-- Without the column a limited key would open the whole workspace.
DELETE FROM "s3_credentials" WHERE "bucket_id" IS NOT NULL;

ALTER TABLE "s3_credentials" DROP COLUMN "bucket_id";
