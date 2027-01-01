-- The older version would run these rules and proposals as rebalancing.
DELETE FROM balance_policies WHERE archive_target_account_id IS NOT NULL;
UPDATE balance_proposals SET state='expired' WHERE kind='archive' AND state='open';
ALTER TABLE balance_proposals DROP COLUMN kind, DROP COLUMN matched_files, DROP COLUMN matched_bytes;
ALTER TABLE balance_policies DROP COLUMN archive_target_account_id, DROP COLUMN archive_types;
ALTER TABLE storage_pools DROP COLUMN upload_routing;
