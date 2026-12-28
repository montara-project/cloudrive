DROP VIEW category_watch_sources;
DROP TABLE category_watch_wakes;
DROP TRIGGER count_sources_insert ON category_files;
DROP TRIGGER count_sources_delete ON category_files;
DROP TRIGGER count_sources_update ON category_files;
DROP FUNCTION count_category_sources();
DROP TABLE category_source_counts;
-- Older readers do not understand non-path entries.
DELETE FROM category_files WHERE scan_drive<>'' OR COALESCE(entry->>'source','my_drive')<>'my_drive';
DROP INDEX category_google_keys;
ALTER TABLE category_files DROP COLUMN scan_drive;
DROP TABLE category_drive_scans;
UPDATE category_scans s SET revision=revision+1,checkpoint=NULL,indexed=false
FROM storage_accounts a JOIN providers p ON p.id=a.provider_id
WHERE s.account_id=a.id AND p.slug='google_drive' AND COALESCE(a.settings->>'root_folder_id','') IN ('','root');
ALTER TABLE category_scans DROP COLUMN next_at,DROP COLUMN page_token;
