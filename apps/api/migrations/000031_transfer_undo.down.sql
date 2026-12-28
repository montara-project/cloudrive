DELETE FROM storage_transfer_jobs WHERE operation = 'restore';
ALTER TABLE storage_transfer_items DROP COLUMN undo_of, DROP COLUMN restored_at, DROP COLUMN proof;
ALTER TABLE storage_transfer_jobs DROP COLUMN undo_of,
    DROP CONSTRAINT storage_transfer_jobs_operation_check,
    ADD CONSTRAINT storage_transfer_jobs_operation_check CHECK (operation IN ('copy','move'));
