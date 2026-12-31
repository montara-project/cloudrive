CREATE TABLE category_paths (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    ancestors text[] NOT NULL,
    entry jsonb NOT NULL,
    digest bytea NOT NULL UNIQUE
);
CREATE INDEX category_path_ancestors ON category_paths USING gin(ancestors);

CREATE OR REPLACE FUNCTION category_path_digest(ws uuid, ancestors text[], entry jsonb) RETURNS bytea LANGUAGE sql IMMUTABLE PARALLEL SAFE AS
$$SELECT sha256(convert_to(ws::text||ancestors::text||entry::text,'UTF8'))$$;
