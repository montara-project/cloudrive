-- Undo of a move: a restore job works on copies of the moved items, so the
-- original history keeps its result. Proof is the sealed record of the
-- trash step. It is kept until the item is restored, also after a cancel.
ALTER TABLE storage_transfer_jobs DROP CONSTRAINT storage_transfer_jobs_operation_check;
ALTER TABLE storage_transfer_jobs ADD COLUMN undo_of uuid REFERENCES storage_transfer_jobs ON DELETE CASCADE,
    ADD CONSTRAINT storage_transfer_jobs_operation_check CHECK (operation IN ('copy','move','restore')),
    ADD CONSTRAINT storage_transfer_jobs_undo_check CHECK ((operation = 'restore') = (undo_of IS NOT NULL));
CREATE INDEX storage_transfer_jobs_undo ON storage_transfer_jobs(undo_of, id DESC) WHERE undo_of IS NOT NULL;
CREATE UNIQUE INDEX storage_transfer_jobs_undo_open ON storage_transfer_jobs(undo_of) WHERE finished_at IS NULL;

ALTER TABLE storage_transfer_items ADD COLUMN proof text NOT NULL DEFAULT '',
    ADD COLUMN restored_at timestamptz,
    ADD COLUMN undo_of bigint REFERENCES storage_transfer_items ON DELETE SET NULL;
CREATE INDEX storage_transfer_items_undo ON storage_transfer_items(undo_of, id DESC) WHERE undo_of IS NOT NULL;
