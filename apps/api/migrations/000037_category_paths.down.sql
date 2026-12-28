-- Same lock order as the up migration.
LOCK TABLE workspaces, category_scans IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE category_orphans, category_path_orphans IN EXCLUSIVE MODE;
DROP VIEW category_files;
LOCK TABLE category_access IN ACCESS EXCLUSIVE MODE;

DROP TRIGGER access_paths_delete ON category_access;
DROP TRIGGER access_paths_update ON category_access;
DROP INDEX category_access_path;
ALTER TABLE category_access DROP CONSTRAINT category_access_path_id_fkey;
CREATE FUNCTION pg_temp.category_chain(pair bigint) RETURNS text[] LANGUAGE sql STABLE AS
$$SELECT ancestors FROM category_paths WHERE id=pair$$;
CREATE FUNCTION pg_temp.category_entry_of(pair bigint) RETURNS jsonb LANGUAGE sql STABLE AS
$$SELECT entry FROM category_paths WHERE id=pair$$;
ALTER TABLE category_access ALTER COLUMN path_id TYPE text[] USING pg_temp.category_chain(path_id),
    ALTER COLUMN source TYPE jsonb USING pg_temp.category_entry_of(path_id);
DROP FUNCTION pg_temp.category_chain(bigint);
DROP FUNCTION pg_temp.category_entry_of(bigint);
ALTER TABLE category_access RENAME COLUMN path_id TO ancestors;
ALTER TABLE category_access RENAME COLUMN source TO entry;
ALTER TABLE category_access ALTER COLUMN ancestors SET DEFAULT '{}';
CREATE INDEX category_access_ancestors ON category_access USING gin(ancestors);
CREATE STATISTICS category_access_source ON (COALESCE(entry->>'source','my_drive')) FROM category_access;

CREATE OR REPLACE TRIGGER access_sources_insert AFTER INSERT ON category_access
    REFERENCING NEW TABLE AS new_files FOR EACH STATEMENT EXECUTE FUNCTION count_category_sources();
CREATE OR REPLACE TRIGGER access_sources_delete AFTER DELETE ON category_access
    REFERENCING OLD TABLE AS old_files FOR EACH STATEMENT EXECUTE FUNCTION count_category_sources();
CREATE OR REPLACE TRIGGER access_sources_update AFTER UPDATE ON category_access
    REFERENCING OLD TABLE AS old_files NEW TABLE AS new_files FOR EACH STATEMENT EXECUTE FUNCTION count_category_sources();
DROP FUNCTION count_access_sources();

-- The outer join is dropped by the planner when a reader skips ancestors.
CREATE VIEW category_files AS
SELECT account_id,object_key,generation,category,search_name,entry,scan_drive,ancestors FROM category_local_files
UNION ALL
SELECT x.account_id,o.object_key,x.generation,o.category,o.search_name,o.entry||x.entry,x.scan_drive,x.ancestors
FROM category_access x JOIN category_objects o ON o.id=x.object_id;

CREATE OR REPLACE FUNCTION insert_category_file() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    ws uuid;
    common jsonb := category_common(NEW.entry);
    object bigint;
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
    INSERT INTO category_access(object_id,account_id,generation,scan_drive,ancestors,entry)
    VALUES(object,NEW.account_id,NEW.generation,NEW.scan_drive,NEW.ancestors,category_private(NEW.entry));
    RETURN NEW;
END
$$;
CREATE TRIGGER insert_category_file INSTEAD OF INSERT ON category_files
    FOR EACH ROW EXECUTE FUNCTION insert_category_file();

DROP TABLE category_path_orphans;
DROP TABLE category_paths;
DROP FUNCTION collect_category_paths(int);
DROP FUNCTION queue_category_paths();
DROP FUNCTION category_path_digest(uuid,text[],jsonb);
ANALYZE category_access;
