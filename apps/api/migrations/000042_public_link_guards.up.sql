-- password_hash uses the same argon2id format as sign-in passwords.
ALTER TABLE public_links
    ADD COLUMN password_hash text CHECK (password_hash <> ''),
    ADD COLUMN max_downloads integer CHECK (max_downloads > 0),
    ADD COLUMN download_count integer NOT NULL DEFAULT 0,
    ADD CONSTRAINT public_links_download_count CHECK (download_count >= 0 AND (max_downloads IS NULL OR download_count <= max_downloads));
