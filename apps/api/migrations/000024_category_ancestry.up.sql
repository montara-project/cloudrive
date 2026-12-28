-- Google folder IDs above each file that the account could read itself.
ALTER TABLE category_files ADD COLUMN ancestors text[] NOT NULL DEFAULT '{}';
CREATE INDEX category_ancestors ON category_files USING gin(ancestors);

-- False while a user listing may still hold files written before this column.
ALTER TABLE category_scans ADD COLUMN ancestry boolean NOT NULL DEFAULT true;
UPDATE category_scans SET ancestry=false;

-- Relist only accounts already in a pool. Their files stay visible until the
-- new listing completes. Accounts joining a pool later are relisted then.
UPDATE category_scans SET ancestry=true,revision=revision+1,checkpoint=NULL,page_token='',indexed=false,
    next_at=CASE WHEN failure='quota' THEN next_at ELSE now() END
WHERE failure<>'denied' AND account_id IN (SELECT account_id FROM storage_pool_members);
