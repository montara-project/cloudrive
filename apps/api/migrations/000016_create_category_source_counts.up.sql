CREATE TABLE category_source_counts (
    account_id uuid REFERENCES category_scans ON DELETE CASCADE,
    source text NOT NULL,
    scan_drive text NOT NULL,
    files bigint NOT NULL CHECK(files>=0),
    PRIMARY KEY(account_id,source,scan_drive)
);
