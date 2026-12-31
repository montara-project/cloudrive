-- The index is the only link between file names and provider files.
DO $$ BEGIN
    IF EXISTS (SELECT FROM virtual_objects) OR EXISTS (SELECT FROM virtual_placements) THEN
        RAISE EXCEPTION 'virtual pools still hold files, delete them before the downgrade';
    END IF;
END $$;
DROP TABLE virtual_blobs, virtual_uploads, virtual_objects, virtual_rotations, virtual_placements;
