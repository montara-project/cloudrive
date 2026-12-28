DROP TRIGGER category_files_deleted ON category_files;
DROP TRIGGER category_files_inserted ON category_files;
DROP FUNCTION adjust_category_file_count();
ALTER TABLE category_scans DROP COLUMN file_count;
