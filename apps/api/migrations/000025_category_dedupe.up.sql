-- Google reports the same file to every account that can see it. Keep one row
-- per distinct metadata snapshot and a small mapping per account. Accounts
-- that see different names, sizes or owners reference different snapshots, so
-- no account is ever shown metadata that its own scan did not return.
-- Same lock order as a publisher: scans before files.
LOCK TABLE workspaces, category_scans IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE category_files IN ACCESS EXCLUSIVE MODE;

CREATE TABLE category_objects (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    object_key text COLLATE "C" NOT NULL,
    category text NOT NULL,
    search_name text NOT NULL,
    entry jsonb NOT NULL,
    digest bytea NOT NULL UNIQUE
);
CREATE TABLE category_access (
    object_id bigint NOT NULL REFERENCES category_objects ON DELETE CASCADE,
    account_id uuid NOT NULL REFERENCES category_scans ON DELETE CASCADE,
    generation uuid NOT NULL,
    scan_drive text NOT NULL DEFAULT '',
    ancestors text[] NOT NULL DEFAULT '{}',
    entry jsonb NOT NULL
);

-- The split is lossless: a field missing from both lists is kept on both sides.
-- Simple expressions, so PostgreSQL inlines them.
CREATE FUNCTION category_private(entry jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE PARALLEL SAFE AS
$$SELECT entry - '{id,name,type,size,content_type,last_modified,owner,account_id,account_name}'::text[]$$;
CREATE FUNCTION category_common(entry jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE PARALLEL SAFE AS
$$SELECT entry - '{source,drive_id,drive_name,parent_id,prefix,shortcut,read_only,starred,unlinked}'::text[]$$;
CREATE FUNCTION category_digest(ws uuid, key text, category text, search text, common jsonb) RETURNS bytea
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS
$$SELECT sha256(decode(replace(ws::text||'/'||length(key)||'/'||key||'/'||category||'/'||length(search)||'/'||search||common::text,'\','\\'),'escape'))$$;

INSERT INTO category_objects(workspace_id,object_key,category,search_name,entry,digest)
SELECT a.workspace_id,f.object_key,f.category,f.search_name,c.entry,
       category_digest(a.workspace_id,f.object_key,f.category,f.search_name,c.entry)
FROM category_files f JOIN storage_accounts a ON a.id=f.account_id JOIN providers p ON p.id=a.provider_id
CROSS JOIN LATERAL (SELECT category_common(f.entry) AS entry) c
WHERE p.slug='google_drive' ORDER BY a.workspace_id,f.object_key
ON CONFLICT(digest) DO NOTHING;

INSERT INTO category_access(object_id,account_id,generation,scan_drive,ancestors,entry)
SELECT o.id,f.account_id,f.generation,f.scan_drive,f.ancestors,category_private(f.entry)
FROM category_files f JOIN storage_accounts a ON a.id=f.account_id JOIN providers p ON p.id=a.provider_id
JOIN category_objects o ON o.digest=category_digest(a.workspace_id,f.object_key,f.category,f.search_name,category_common(f.entry))
WHERE p.slug='google_drive' ORDER BY o.id;

CREATE INDEX category_object_keys ON category_objects(workspace_id,object_key);
CREATE INDEX category_object_page ON category_objects(workspace_id,category,object_key);
ALTER TABLE category_access ADD PRIMARY KEY(object_id,account_id);
CREATE INDEX category_access_drive ON category_access(account_id,scan_drive);
CREATE INDEX category_access_ancestors ON category_access USING gin(ancestors);
-- Without it the source filter looks rare and lists sort every file.
CREATE STATISTICS category_access_source ON (COALESCE(entry->>'source','my_drive')) FROM category_access;

-- Other providers keep full rows. Truncating returns the old space at once.
-- No row changes account or source, so the counters must not move.
CREATE TEMP TABLE category_kept ON COMMIT DROP AS
SELECT f.* FROM category_files f JOIN storage_accounts a ON a.id=f.account_id JOIN providers p ON p.id=a.provider_id
WHERE p.slug<>'google_drive';
TRUNCATE category_files;
DROP INDEX category_google_keys, category_ancestors;
ALTER TABLE category_files DISABLE TRIGGER USER;
INSERT INTO category_files(account_id,object_key,generation,category,search_name,entry,scan_drive,ancestors)
SELECT account_id,object_key,generation,category,search_name,entry,scan_drive,ancestors FROM category_kept;
ALTER TABLE category_files ENABLE TRIGGER USER;
ALTER TABLE category_files RENAME TO category_local_files;

CREATE TRIGGER access_inserted AFTER INSERT ON category_access
    REFERENCING NEW TABLE AS changed_files FOR EACH STATEMENT EXECUTE FUNCTION adjust_category_file_count('1');
CREATE TRIGGER access_deleted AFTER DELETE ON category_access
    REFERENCING OLD TABLE AS changed_files FOR EACH STATEMENT EXECUTE FUNCTION adjust_category_file_count('-1');
CREATE TRIGGER access_sources_insert AFTER INSERT ON category_access
    REFERENCING NEW TABLE AS new_files FOR EACH STATEMENT EXECUTE FUNCTION count_category_sources();
CREATE TRIGGER access_sources_delete AFTER DELETE ON category_access
    REFERENCING OLD TABLE AS old_files FOR EACH STATEMENT EXECUTE FUNCTION count_category_sources();
CREATE TRIGGER access_sources_update AFTER UPDATE ON category_access
    REFERENCING OLD TABLE AS old_files NEW TABLE AS new_files FOR EACH STATEMENT EXECUTE FUNCTION count_category_sources();

-- Removing a mapping only queues its object. A transaction cannot see that
-- another one is removing the last other mapping, and deleting inline would
-- make accounts that change the same files deadlock.
CREATE TABLE category_orphans (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    object_id bigint NOT NULL
);
CREATE FUNCTION queue_category_orphans() RETURNS trigger LANGUAGE plpgsql AS $$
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

-- Publishers lock an object before mapping it. Skipping locked objects means
-- this never waits; they stay queued. The delete takes a new snapshot after
-- the locks, so it sees every mapping committed before them.
CREATE FUNCTION collect_category_objects(batch int) RETURNS bigint LANGUAGE plpgsql AS $$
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

-- The former table, for readers and plain inserts written against it.
CREATE VIEW category_files AS
SELECT account_id,object_key,generation,category,search_name,entry,scan_drive,ancestors FROM category_local_files
UNION ALL
SELECT x.account_id,o.object_key,x.generation,o.category,o.search_name,o.entry||x.entry,x.scan_drive,x.ancestors
FROM category_access x JOIN category_objects o ON o.id=x.object_id;

CREATE FUNCTION insert_category_file() RETURNS trigger LANGUAGE plpgsql AS $$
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
ANALYZE category_objects, category_access;
