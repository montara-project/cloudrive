DROP VIEW category_monitor;
DROP TABLE category_history;
ALTER TABLE category_drive_scans DROP COLUMN requested;
ALTER TABLE category_scans DROP COLUMN requested;
ALTER TABLE storage_accounts DROP COLUMN category_paused, DROP COLUMN category_control;
