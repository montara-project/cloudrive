-- A negative plan is a rescan in progress, which older code does not know.
UPDATE storage_transfer_jobs SET plan = 0 WHERE plan < 0;
ALTER TABLE storage_transfer_items DROP COLUMN shared_with;
ALTER TABLE storage_transfer_jobs DROP COLUMN force_move, DROP COLUMN force_confirmed_by,
    DROP COLUMN force_confirmed_at, DROP COLUMN force_confirmed_plan;
