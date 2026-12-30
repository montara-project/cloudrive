-- Keep the constraint names used by existing version 40 databases.
CREATE TABLE category_local_files (
    account_id uuid CONSTRAINT category_files_account_id_not_null NOT NULL CONSTRAINT category_files_account_id_fkey REFERENCES category_scans(account_id) ON DELETE CASCADE,
    object_key text COLLATE "C" CONSTRAINT category_files_object_key_not_null NOT NULL,
    generation uuid CONSTRAINT category_files_generation_not_null NOT NULL,
    category text CONSTRAINT category_files_category_not_null NOT NULL,
    search_name text CONSTRAINT category_files_search_name_not_null NOT NULL,
    entry jsonb CONSTRAINT category_files_entry_not_null NOT NULL,
    scan_drive text CONSTRAINT category_files_scan_drive_not_null NOT NULL DEFAULT '',
    ancestors text[] CONSTRAINT category_files_ancestors_not_null NOT NULL DEFAULT '{}',
    CONSTRAINT category_files_pkey PRIMARY KEY (account_id, object_key)
);
CREATE INDEX category_page ON category_local_files(account_id, category, object_key);
CREATE INDEX category_drive_files ON category_local_files(account_id,scan_drive);

-- Only actual inserts/deletes enter the transition table. ON CONFLICT
-- updates keep the account key and contribute nothing, even on retries.
CREATE OR REPLACE FUNCTION adjust_category_file_count() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE category_scans s SET file_count = s.file_count + delta.files
    FROM (SELECT account_id, sum(TG_ARGV[0]::int) AS files
          FROM changed_files GROUP BY account_id) delta
    WHERE delta.account_id = s.account_id;
    RETURN NULL;
END
$$;

CREATE TRIGGER category_files_inserted AFTER INSERT ON category_local_files
    REFERENCING NEW TABLE AS changed_files
    FOR EACH STATEMENT EXECUTE FUNCTION adjust_category_file_count('1');

CREATE TRIGGER category_files_deleted AFTER DELETE ON category_local_files
    REFERENCING OLD TABLE AS changed_files
    FOR EACH STATEMENT EXECUTE FUNCTION adjust_category_file_count('-1');

CREATE OR REPLACE FUNCTION count_category_sources() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP <> 'INSERT' THEN
        UPDATE category_source_counts c SET files=c.files-d.n FROM
          (SELECT account_id,COALESCE(entry->>'source','my_drive') AS source,scan_drive,count(*) n
           FROM old_files GROUP BY 1,2,3) d
        WHERE (c.account_id,c.source,c.scan_drive)=(d.account_id,d.source,d.scan_drive);
    END IF;
    IF TG_OP <> 'DELETE' THEN
        INSERT INTO category_source_counts
        SELECT account_id,COALESCE(entry->>'source','my_drive'),scan_drive,count(*)
        FROM new_files GROUP BY 1,2,3
        ON CONFLICT(account_id,source,scan_drive) DO UPDATE SET files=category_source_counts.files+excluded.files;
    END IF;
    RETURN NULL;
END
$$;
CREATE TRIGGER count_sources_insert AFTER INSERT ON category_local_files
    REFERENCING NEW TABLE AS new_files FOR EACH STATEMENT EXECUTE FUNCTION count_category_sources();
CREATE TRIGGER count_sources_delete AFTER DELETE ON category_local_files
    REFERENCING OLD TABLE AS old_files FOR EACH STATEMENT EXECUTE FUNCTION count_category_sources();
CREATE TRIGGER count_sources_update AFTER UPDATE ON category_local_files
    REFERENCING OLD TABLE AS old_files NEW TABLE AS new_files FOR EACH STATEMENT EXECUTE FUNCTION count_category_sources();
