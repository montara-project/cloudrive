ALTER TABLE category_scans
    ADD COLUMN next_at timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN page_token text NOT NULL DEFAULT '';

-- Leave old files visible until the first successful expanded user scan.
UPDATE category_scans s SET revision=revision+1,checkpoint=NULL,indexed=false
FROM storage_accounts a JOIN providers p ON p.id=a.provider_id
WHERE s.account_id=a.id AND p.slug='google_drive'
  AND COALESCE(a.settings->>'root_folder_id','') IN ('','root') AND s.failure<>'denied';

-- Empty drive_id is the paginated membership listing. Its generation
-- marks the drives seen so far. Only the final page may retire absentees.
CREATE TABLE category_drive_scans (
    account_id uuid REFERENCES category_scans ON DELETE CASCADE,
    drive_id text NOT NULL,
    drive_name text NOT NULL DEFAULT '',
    seen uuid,
    generation uuid NOT NULL DEFAULT gen_random_uuid(),
    checkpoint bytea,
    indexed boolean NOT NULL DEFAULT false,
    failure text NOT NULL DEFAULT '',
    updated_at timestamptz NOT NULL DEFAULT now(),
    next_at timestamptz NOT NULL DEFAULT now(),
    page_token text NOT NULL DEFAULT '',
    PRIMARY KEY(account_id,drive_id)
);
CREATE INDEX category_drive_due ON category_drive_scans(account_id,next_at);
ALTER TABLE category_files ADD COLUMN scan_drive text NOT NULL DEFAULT '';
CREATE INDEX category_drive_files ON category_files(account_id,scan_drive);
CREATE INDEX category_google_keys ON category_files(object_key,account_id);

-- Status events must never scan category_files. Count real transitions,
-- including file moves between streams on conflict updates.
CREATE TABLE category_source_counts (
    account_id uuid REFERENCES category_scans ON DELETE CASCADE,
    source text NOT NULL,
    scan_drive text NOT NULL,
    files bigint NOT NULL CHECK(files>=0),
    PRIMARY KEY(account_id,source,scan_drive)
);
INSERT INTO category_source_counts SELECT account_id,'my_drive','',file_count FROM category_scans;

CREATE FUNCTION count_category_sources() RETURNS trigger LANGUAGE plpgsql AS $$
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
CREATE TRIGGER count_sources_insert AFTER INSERT ON category_files
    REFERENCING NEW TABLE AS new_files FOR EACH STATEMENT EXECUTE FUNCTION count_category_sources();
CREATE TRIGGER count_sources_delete AFTER DELETE ON category_files
    REFERENCING OLD TABLE AS old_files FOR EACH STATEMENT EXECUTE FUNCTION count_category_sources();
CREATE TRIGGER count_sources_update AFTER UPDATE ON category_files
    REFERENCING OLD TABLE AS old_files NEW TABLE AS new_files FOR EACH STATEMENT EXECUTE FUNCTION count_category_sources();

CREATE TABLE category_watch_wakes (
    account_id uuid REFERENCES category_scans ON DELETE CASCADE,
    drive_id text NOT NULL,
    PRIMARY KEY(account_id,drive_id)
);
CREATE VIEW category_watch_sources AS
SELECT s.account_id,s.drive_id,s.page_token FROM (
    SELECT account_id,'' AS drive_id,page_token,failure FROM category_scans
    UNION ALL
    SELECT account_id,drive_id,page_token,failure FROM category_drive_scans WHERE drive_id<>''
) s JOIN storage_accounts a ON a.id=s.account_id JOIN providers p ON p.id=a.provider_id
WHERE p.slug='google_drive' AND a.status='active' AND a.deleted_at IS NULL AND p.is_active AND p.deleted_at IS NULL
  AND COALESCE(a.settings->>'root_folder_id','') IN ('','root') AND s.page_token<>'' AND s.failure<>'denied';
