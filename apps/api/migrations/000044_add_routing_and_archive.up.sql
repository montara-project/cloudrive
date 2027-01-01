-- Checked again by the API, which also requires pool members as targets.
ALTER TABLE storage_pools ADD COLUMN upload_routing jsonb NOT NULL
    DEFAULT '{"strategy":"most_free","account_ids":[],"min_size_bytes":0,"file_types":[]}'
    CHECK ((upload_routing->>'strategy' IN ('most_free','priority','size_route')) IS TRUE);

-- A target turns the rule into an archive rule. Without its target the rule
-- would change meaning, so it goes too.
ALTER TABLE balance_policies
    ADD COLUMN archive_target_account_id uuid REFERENCES storage_accounts ON DELETE CASCADE,
    ADD COLUMN archive_types text[] NOT NULL DEFAULT '{}',
    ADD CHECK (archive_target_account_id <> account_id);
CREATE INDEX balance_policies_archive_target ON balance_policies(archive_target_account_id) WHERE archive_target_account_id IS NOT NULL;

ALTER TABLE balance_proposals
    ADD COLUMN kind text NOT NULL DEFAULT 'balance' CHECK (kind IN ('balance','archive')),
    -- Everything the rule matched in the index, also beyond max_items.
    ADD COLUMN matched_files bigint NOT NULL DEFAULT 0,
    ADD COLUMN matched_bytes bigint NOT NULL DEFAULT 0;
