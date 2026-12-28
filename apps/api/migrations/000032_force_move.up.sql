-- Force Move: a person may accept that shared files they own leave their
-- source, which ends everyone's access. The consent names the exact plan.
ALTER TABLE storage_transfer_jobs ADD COLUMN force_move boolean NOT NULL DEFAULT false,
    ADD COLUMN force_confirmed_by uuid,
    ADD COLUMN force_confirmed_at timestamptz,
    ADD COLUMN force_confirmed_plan integer,
    ADD CONSTRAINT storage_transfer_jobs_force_check CHECK (NOT force_move OR operation = 'move' AND origin = 'manual'
        AND (status NOT IN ('queued','running') OR force_confirmed_plan IS NOT DISTINCT FROM plan
            AND force_confirmed_by IS NOT NULL AND force_confirmed_at IS NOT NULL));

-- Digest of who could open an owned shared file when it was scanned. Empty for
-- everything that Force Move does not cover.
ALTER TABLE storage_transfer_items ADD COLUMN shared_with text NOT NULL DEFAULT '';
