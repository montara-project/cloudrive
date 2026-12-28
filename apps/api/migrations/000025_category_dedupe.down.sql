LOCK TABLE workspaces, category_scans IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE category_local_files, category_access, category_objects IN ACCESS EXCLUSIVE MODE;
-- Same accounts and sources as before, so the counters must not move.
ALTER TABLE category_local_files DISABLE TRIGGER USER;
INSERT INTO category_local_files(account_id,object_key,generation,category,search_name,entry,scan_drive,ancestors)
SELECT x.account_id,o.object_key,x.generation,o.category,o.search_name,o.entry||x.entry,x.scan_drive,x.ancestors
FROM category_access x JOIN category_objects o ON o.id=x.object_id;
ALTER TABLE category_local_files ENABLE TRIGGER USER;
DROP VIEW category_files;
DROP FUNCTION insert_category_file();
ALTER TABLE category_local_files RENAME TO category_files;
CREATE INDEX category_google_keys ON category_files(object_key,account_id);
CREATE INDEX category_ancestors ON category_files USING gin(ancestors);
DROP TABLE category_access;
DROP TABLE category_objects;
DROP TABLE category_orphans;
DROP FUNCTION collect_category_objects(int);
DROP FUNCTION queue_category_orphans();
DROP FUNCTION category_digest(uuid,text,text,text,jsonb);
DROP FUNCTION category_common(jsonb);
DROP FUNCTION category_private(jsonb);
ANALYZE category_files;
