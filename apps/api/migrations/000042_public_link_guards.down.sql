-- Without these columns a guarded link would open for everyone.
UPDATE public_links SET revoked_at = now()
WHERE revoked_at IS NULL AND (password_hash IS NOT NULL OR max_downloads IS NOT NULL);
ALTER TABLE public_links
    DROP CONSTRAINT public_links_download_count,
    DROP COLUMN download_count,
    DROP COLUMN max_downloads,
    DROP COLUMN password_hash;
