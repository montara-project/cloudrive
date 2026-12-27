-- Hold writers until the backfill and both triggers are installed.
ALTER TABLE category_scans ADD COLUMN file_count bigint NOT NULL DEFAULT 0 CHECK (file_count >= 0);
LOCK TABLE category_files IN SHARE ROW EXCLUSIVE MODE;

UPDATE category_scans s SET file_count = totals.files
FROM (SELECT account_id, count(*) AS files FROM category_files GROUP BY account_id) totals
WHERE totals.account_id = s.account_id;

-- Only actual inserts/deletes enter the transition table. ON CONFLICT
-- updates keep the account key and contribute nothing, even on retries.
CREATE FUNCTION adjust_category_file_count() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE category_scans s SET file_count = s.file_count + delta.files
    FROM (SELECT account_id, sum(TG_ARGV[0]::int) AS files
          FROM changed_files GROUP BY account_id) delta
    WHERE delta.account_id = s.account_id;
    RETURN NULL;
END
$$;

CREATE TRIGGER category_files_inserted AFTER INSERT ON category_files
    REFERENCING NEW TABLE AS changed_files
    FOR EACH STATEMENT EXECUTE FUNCTION adjust_category_file_count('1');

CREATE TRIGGER category_files_deleted AFTER DELETE ON category_files
    REFERENCING OLD TABLE AS changed_files
    FOR EACH STATEMENT EXECUTE FUNCTION adjust_category_file_count('-1');
