-- Accounts share a snapshot only when the metadata they can see matches.
CREATE TABLE category_objects (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    object_key text COLLATE "C" NOT NULL,
    category text NOT NULL,
    search_name text NOT NULL,
    entry jsonb NOT NULL,
    digest bytea NOT NULL UNIQUE
);
CREATE INDEX category_object_keys ON category_objects(workspace_id,object_key);
CREATE INDEX category_object_page ON category_objects(workspace_id,category,object_key);

-- The split is lossless: a field missing from both lists is kept on both sides.
-- Simple expressions, so PostgreSQL inlines them.
CREATE OR REPLACE FUNCTION category_private(entry jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE PARALLEL SAFE AS
$$SELECT entry - '{id,name,type,size,content_type,last_modified,owner,account_id,account_name}'::text[]$$;
CREATE OR REPLACE FUNCTION category_common(entry jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE PARALLEL SAFE AS
$$SELECT entry - '{source,drive_id,drive_name,parent_id,prefix,shortcut,read_only,starred,unlinked}'::text[]$$;
CREATE OR REPLACE FUNCTION category_digest(ws uuid, key text, category text, search text, common jsonb) RETURNS bytea
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS
$$SELECT sha256(decode(replace(ws::text||'/'||length(key)||'/'||key||'/'||category||'/'||length(search)||'/'||search||common::text,'\','\\'),'escape'))$$;
