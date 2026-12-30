DO $$ BEGIN
    IF EXISTS (SELECT FROM s3_buckets WHERE storage_account_id IS NULL) THEN
        RAISE EXCEPTION 'remove pool bucket mappings before the downgrade';
    END IF;
END $$;
DROP TABLE s3_buckets;
