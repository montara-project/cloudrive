-- Preserve ordered keyset pagination for rare types. Rebuild the remaining
-- indexes once after the access rewrite to reclaim space from earlier scans.
-- category_orphans is a short-lived queue whose primary key can outlive a
-- large backfill. Take locks in the same order as the collector.
REINDEX TABLE category_orphans;
REINDEX TABLE category_objects;
