# S3 gateway on accounts without an S3 API

`Registry.Gateway` opens an account for S3 clients. Accounts with protocol `s3_compatible` are
passed through. Google Drive, Dropbox, OneDrive, SMB and local accounts get `gatewayTree`, which
adds what `aws s3 sync` and `rclone sync` rely on. Other code keeps using `Registry.For`: the
mover, transfers and My Drive depend on the plain connector listing.

## Listing

`treeWalk` visits folders in the byte order of the keys and stops at the page size. The page token
holds the last key returned, so any replica can continue a listing.

- Sync clients compare two sorted lists. A wrong order makes them upload or delete the wrong files.
- An error in one folder fails the whole request. `sync --delete` would remove local files that a
  short listing left out.
- After 20 seconds the walk returns a short page with a token instead of running into a timeout.
- A folder is cached for one minute, and only for pages that continue a listing. A new listing
  always reads the provider.
- Google documents and shortcuts have no bytes and are left out. Two folders with the same name in
  one parent return an error that names the folder, because their keys cannot be told apart.
- Folders are read one by one. Trees with thousands of folders list slowly.

## ETags

Cloud drives report a file ID, which stays the same after an overwrite. `tagged` builds the ETag
from the ID, the size and the modification time. It ends in `-1`, so clients do not read it as an
MD5 of the content.

## Uploads

- Parts are written to `S3_STAGING_DIR` and sent to the provider on Complete. Clients upload parts
  in parallel, while Dropbox and OneDrive accept them only in order.
- Parts are lost with the disk, and replicas need a shared directory. The client then gets
  `NoSuchUpload` and starts again. Abandoned parts are removed after seven days.
- A repeated Complete waits for the first one and returns its result.
- `exactReader` fails when a body is shorter or longer than declared, so a broken upload never
  replaces a file.
- On Google Drive a PUT to an existing key replaces the content of that file. Search results lag
  behind writes, so the file is checked again by ID.
- Dropbox above 150 MB and OneDrive above 250 MB use an upload session.

Paths of cloud files are cached for one minute. Changes made outside Cloudrive can stay unseen for
that long.

## Test with real clients

`TestRealClients` runs aws-cli and rclone in Docker: sync, sync again, change and delete a file,
download, copy, move and bulk delete.

```sh
cd apps/api
TEST_S3_CLIENTS=1 go test -run TestRealClients ./internal/handlers/s3gateway/
```

Set `TEST_S3_BACKEND=host:port` to cover an S3 account too. The server needs the login
`minioadmin`/`minioadmin` and a bucket named `clients`. On macOS, `TMPDIR` must be a path without
symbolic links.
