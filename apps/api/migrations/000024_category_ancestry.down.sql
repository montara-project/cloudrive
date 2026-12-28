ALTER TABLE category_scans DROP COLUMN ancestry;
DROP INDEX category_ancestors;
ALTER TABLE category_files DROP COLUMN ancestors;
