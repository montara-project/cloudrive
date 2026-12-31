CREATE TABLE category_access (
    object_id bigint NOT NULL REFERENCES category_objects ON DELETE CASCADE,
    account_id uuid NOT NULL REFERENCES category_scans ON DELETE CASCADE,
    generation uuid NOT NULL,
    scan_drive text NOT NULL DEFAULT '',
    path_id bigint CONSTRAINT category_access_ancestors_not_null NOT NULL REFERENCES category_paths ON DELETE CASCADE,
    source text CONSTRAINT category_access_entry_not_null NOT NULL,
    PRIMARY KEY (object_id, account_id)
);
CREATE INDEX category_access_drive ON category_access(account_id,scan_drive);
CREATE INDEX category_access_path ON category_access(path_id,account_id);

CREATE TRIGGER access_inserted AFTER INSERT ON category_access
    REFERENCING NEW TABLE AS changed_files FOR EACH STATEMENT EXECUTE FUNCTION adjust_category_file_count('1');
CREATE TRIGGER access_deleted AFTER DELETE ON category_access
    REFERENCING OLD TABLE AS changed_files FOR EACH STATEMENT EXECUTE FUNCTION adjust_category_file_count('-1');

-- Queue removals so concurrent publishers never delete each other's objects.
CREATE TABLE category_orphans (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    object_id bigint NOT NULL
);
CREATE OR REPLACE FUNCTION queue_category_orphans() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        INSERT INTO category_orphans(object_id) SELECT DISTINCT object_id FROM old_files;
    ELSE
        INSERT INTO category_orphans(object_id) SELECT object_id FROM old_files EXCEPT SELECT object_id FROM new_files;
    END IF;
    RETURN NULL;
END
$$;
CREATE TRIGGER access_orphans_delete AFTER DELETE ON category_access
    REFERENCING OLD TABLE AS old_files FOR EACH STATEMENT EXECUTE FUNCTION queue_category_orphans();
CREATE TRIGGER access_orphans_update AFTER UPDATE ON category_access
    REFERENCING OLD TABLE AS old_files NEW TABLE AS new_files FOR EACH STATEMENT EXECUTE FUNCTION queue_category_orphans();

-- Locked objects stay queued until the publisher releases them.
CREATE OR REPLACE FUNCTION collect_category_objects(batch int) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
    queued bigint[];
    locked bigint[];
    removed bigint;
BEGIN
    SELECT array_agg(id) INTO queued FROM (SELECT id FROM category_orphans ORDER BY id LIMIT batch FOR UPDATE SKIP LOCKED) q;
    IF queued IS NULL THEN RETURN 0; END IF;
    SELECT array_agg(id) INTO locked FROM (
        SELECT id FROM category_objects WHERE id IN (SELECT object_id FROM category_orphans WHERE id=ANY(queued))
        FOR UPDATE SKIP LOCKED) o;
    DELETE FROM category_objects o WHERE id=ANY(locked) AND NOT EXISTS(SELECT FROM category_access WHERE object_id=o.id);
    GET DIAGNOSTICS removed = ROW_COUNT;
    DELETE FROM category_orphans q WHERE id=ANY(queued)
        AND (object_id=ANY(locked) OR NOT EXISTS(SELECT FROM category_objects WHERE id=q.object_id));
    RETURN removed;
END
$$;

-- Unused chains are queued and collected exactly like category_objects.
CREATE TABLE category_path_orphans (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    path_id bigint NOT NULL
);
CREATE OR REPLACE FUNCTION queue_category_paths() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        INSERT INTO category_path_orphans(path_id) SELECT DISTINCT path_id FROM old_files WHERE path_id IS NOT NULL;
    ELSE
        INSERT INTO category_path_orphans(path_id)
        SELECT path_id FROM old_files WHERE path_id IS NOT NULL EXCEPT SELECT path_id FROM new_files;
    END IF;
    RETURN NULL;
END
$$;
CREATE TRIGGER access_paths_delete AFTER DELETE ON category_access
    REFERENCING OLD TABLE AS old_files FOR EACH STATEMENT EXECUTE FUNCTION queue_category_paths();
CREATE TRIGGER access_paths_update AFTER UPDATE ON category_access
    REFERENCING OLD TABLE AS old_files NEW TABLE AS new_files FOR EACH STATEMENT EXECUTE FUNCTION queue_category_paths();

CREATE OR REPLACE FUNCTION collect_category_paths(batch int) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
    queued bigint[];
    locked bigint[];
    removed bigint;
BEGIN
    SELECT array_agg(id) INTO queued FROM (SELECT id FROM category_path_orphans ORDER BY id LIMIT batch FOR UPDATE SKIP LOCKED) q;
    IF queued IS NULL THEN RETURN 0; END IF;
    SELECT array_agg(id) INTO locked FROM (
        SELECT id FROM category_paths WHERE id IN (SELECT path_id FROM category_path_orphans WHERE id=ANY(queued))
        FOR UPDATE SKIP LOCKED) p;
    DELETE FROM category_paths p WHERE id=ANY(locked) AND NOT EXISTS(SELECT FROM category_access WHERE path_id=p.id);
    GET DIAGNOSTICS removed = ROW_COUNT;
    DELETE FROM category_path_orphans q WHERE id=ANY(queued)
        AND (path_id=ANY(locked) OR NOT EXISTS(SELECT FROM category_paths WHERE id=q.path_id));
    RETURN removed;
END
$$;

-- count_category_sources still serves category_local_files, which keeps entry.
CREATE OR REPLACE FUNCTION count_access_sources() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP <> 'INSERT' THEN
        UPDATE category_source_counts c SET files=c.files-d.n FROM
          (SELECT account_id,source,scan_drive,count(*) n FROM old_files GROUP BY 1,2,3) d
        WHERE (c.account_id,c.source,c.scan_drive)=(d.account_id,d.source,d.scan_drive);
    END IF;
    IF TG_OP <> 'DELETE' THEN
        INSERT INTO category_source_counts
        SELECT account_id,source,scan_drive,count(*) FROM new_files GROUP BY 1,2,3
        ON CONFLICT(account_id,source,scan_drive) DO UPDATE SET files=category_source_counts.files+excluded.files;
    END IF;
    RETURN NULL;
END
$$;
CREATE TRIGGER access_sources_insert AFTER INSERT ON category_access
    REFERENCING NEW TABLE AS new_files FOR EACH STATEMENT EXECUTE FUNCTION count_access_sources();
CREATE TRIGGER access_sources_delete AFTER DELETE ON category_access
    REFERENCING OLD TABLE AS old_files FOR EACH STATEMENT EXECUTE FUNCTION count_access_sources();
CREATE TRIGGER access_sources_update AFTER UPDATE ON category_access
    REFERENCING OLD TABLE AS old_files NEW TABLE AS new_files FOR EACH STATEMENT EXECUTE FUNCTION count_access_sources();

-- The outer join is dropped by the planner when a reader needs neither column.
CREATE VIEW category_files AS
SELECT account_id,object_key,generation,category,search_name,entry,scan_drive,ancestors FROM category_local_files
UNION ALL
SELECT x.account_id,o.object_key,x.generation,o.category,o.search_name,o.entry||p.entry,x.scan_drive,p.ancestors
FROM category_access x JOIN category_objects o ON o.id=x.object_id LEFT JOIN category_paths p ON p.id=x.path_id;

CREATE OR REPLACE FUNCTION insert_category_file() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    ws uuid;
    common jsonb := category_common(NEW.entry);
    private jsonb := category_private(NEW.entry);
    object bigint;
    path bigint;
BEGIN
    NEW.scan_drive := coalesce(NEW.scan_drive,'');
    NEW.ancestors := coalesce(NEW.ancestors,'{}');
    SELECT a.workspace_id INTO ws FROM storage_accounts a JOIN providers p ON p.id=a.provider_id
    WHERE a.id=NEW.account_id AND p.slug='google_drive';
    IF ws IS NULL THEN
        INSERT INTO category_local_files(account_id,object_key,generation,category,search_name,entry,scan_drive,ancestors)
        VALUES(NEW.account_id,NEW.object_key,NEW.generation,NEW.category,NEW.search_name,NEW.entry,NEW.scan_drive,NEW.ancestors);
        RETURN NEW;
    END IF;
    IF EXISTS(SELECT FROM category_objects o JOIN category_access x ON x.object_id=o.id
              WHERE o.workspace_id=ws AND o.object_key=NEW.object_key AND x.account_id=NEW.account_id) THEN
        RAISE unique_violation USING MESSAGE='category file already indexed for this account';
    END IF;
    INSERT INTO category_objects(workspace_id,object_key,category,search_name,entry,digest)
    VALUES(ws,NEW.object_key,NEW.category,NEW.search_name,common,
           category_digest(ws,NEW.object_key,NEW.category,NEW.search_name,common))
    ON CONFLICT(digest) DO UPDATE SET category=excluded.category RETURNING id INTO object;
    INSERT INTO category_paths(workspace_id,ancestors,entry,digest)
    VALUES(ws,NEW.ancestors,private,category_path_digest(ws,NEW.ancestors,private))
    ON CONFLICT(digest) DO UPDATE SET ancestors=excluded.ancestors RETURNING id INTO path;
    INSERT INTO category_access(object_id,account_id,generation,scan_drive,path_id,source)
    VALUES(object,NEW.account_id,NEW.generation,NEW.scan_drive,path,coalesce(private->>'source','my_drive'));
    RETURN NEW;
END
$$;
CREATE TRIGGER insert_category_file INSTEAD OF INSERT ON category_files
    FOR EACH ROW EXECUTE FUNCTION insert_category_file();
