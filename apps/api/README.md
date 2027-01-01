# cloudrive api

Go API server for cloudrive — organizations, workspaces, connected storage
accounts, and an S3-compatible gateway that fronts those accounts. Built on
Fiber v3, PostgreSQL (via `database/sql` + `lib/pq`), and Authula for
authentication.

## Layout

- `cmd/api` — HTTP server entrypoint (`main.go`, `routes.go`, `server.go`)
- `cmd/migrate` — migration runner
- `internal/handlers` — JSON REST handlers (management API)
- `internal/handlers/s3gateway` — S3-compatible gateway (XML, path-style, SigV4)
- `internal/lib/connectors` — storage provider connectors (cached per account by
  `internal/lib/connectors.Registry.For`; `app.Application.AccountsChanged` invalidates)
- `internal/oauth` — just-in-time OAuth token refresh for connected accounts
  (per-account singleflight, rotates tokens back into the vault)
- `internal/lib` — cross-layer utilities (`apperr`, `validator`, `secretbox`, `sigv4`, `provideroauth`, `email`)
- `internal/repositories`, `internal/models`, `internal/dtos` — data layer
- `migrations` — SQL migrations (golang-migrate format)

## Database upgrades

The numbered `create_*.up.sql` and `create_*.down.sql` pairs build the version 40
schema. Fresh databases can start here. Databases already at version 40 need no changes.
PostgreSQL 18 or later is required, because the schema uses `uuidv7()`.

For an older database, use the previous release (commit `5e83162`) to run
`make db/migrations/up` first. Verify that `SELECT version, dirty FROM schema_migrations`
returns `40, false` before switching binaries. Forcing version 40 skips required
schema and data changes. The new intermediate versions have different meanings.

Dev databases from before January 2027 may have run the connect flow migrations as versions
42 and 43. They are 48 and 49 now. The migrator sees this and sets such a database back to 41, so
the next `up` adds what is missing and keeps the connected keys.

## Running

```sh
cp .env.example .env       # fill in DB_DSN, STORAGE_CREDENTIALS_KEYS, etc.
make db/migrations/up      # apply migrations (add /seed for dev seeders)
make run                   # go run ./cmd/api with configuration from .env
```

`make build/api` and `make build/migrate` produce binaries in `./bin`.

## Container

The Dockerfile (`deploy/Dockerfile`) builds a static distroless image
(`gcr.io/distroless/static-debian12:nonroot`, no shell, non-root user) containing the
`api` + `migrate` binaries (with SQL migrations embedded), `templates/`, `public/`, and a
writable `./tmp` directory. Its build context is `apps/api`. The API listens on 8080; the
S3 gateway on `S3_API_PORT` (default 9000, `0` disables it).

The binary reads its configuration from environment variables using the
same names as `.env.example` (a flag passed after the image name still
overrides its variable):

```sh
docker build -f apps/api/deploy/Dockerfile -t cloudrive-api apps/api
docker run -e MACHINE_ID=1 -e APP_SECRET=... -e DB_DSN=... \
    -e WEB_URL=... -e AUTH_BASE_URL=... \
    -e RESEND_API_KEY=... -e RESEND_FROM_EMAIL=... -e RESEND_DEBUG_TO_EMAIL=... \
    -e STORAGE_CREDENTIALS_KEYS=v1:<base64-32-byte-key> \
    -e MIGRATE_ON_BOOT=true -e SEED_ON_BOOT=true -e SUPER_USER=admin@example.com:changeme123 \
    -p 8080:8080 cloudrive-api
```

With `SEED_ON_BOOT=true`, the API runs every idempotent seeder (the storage
provider catalog and the `SUPER_USER` account via Authula) before serving.
Only set variables take effect, so compose `env_file` or `docker run -e`
work directly; no `.env` is baked into the image.

Auth endpoints are served by Authula under `/v1/auth`. Everything else under
`/v1` requires a bearer token (`Authorization: Bearer <jwt>`). Health checks live at `/health`.

## S3 gateway

The gateway has two surfaces:

1. **Management API** — JSON endpoints on the main listener for issuing
   SigV4 credentials and mapping bucket names onto storage accounts.
2. **S3-compatible API** — a dedicated Fiber app on `S3_API_PORT` (default
   `9000`; `0` disables it) speaking the AWS S3 REST dialect: XML bodies,
   path-style addressing, SigV4 auth (header or presigned URL). Point any
   S3 client at it with the issued access key/secret.

### Management endpoints

Registered in `cmd/api/routes.go`, implemented in
`internal/handlers/s3_gateway.go`. All require a bearer token; create/delete
operations additionally require org `owner` or `admin` role.

| Method   | Path                                                | Handler            | Description                                                                               |
| -------- | --------------------------------------------------- | ------------------ | ----------------------------------------------------------------------------------------- |
| `POST`   | `/v1/workspaces/:wsId/s3/credentials`               | `CreateCredential` | Issue a SigV4 access key. The secret is returned once and stored encrypted (AES-256-GCM). |
| `GET`    | `/v1/workspaces/:wsId/s3/credentials`               | `ListCredentials`  | List the workspace's access keys (secrets never returned). Paginated.                     |
| `DELETE` | `/v1/workspaces/:wsId/s3/credentials/:credentialId` | `RevokeCredential` | Revoke an access key; it stops authenticating immediately.                                |
| `POST`   | `/v1/workspaces/:wsId/s3/buckets`                   | `CreateBucket`     | Map an S3 bucket name onto a connected storage account (optional `root_prefix`).          |
| `GET`    | `/v1/workspaces/:wsId/s3/buckets`                   | `ListBuckets`      | List the workspace's bucket mappings. Paginated.                                          |
| `DELETE` | `/v1/workspaces/:wsId/s3/buckets/:bucketId`         | `DeleteBucket`     | Remove the bucket mapping; objects in the backing account are untouched.                  |

### S3-compatible endpoints

Implemented in `internal/handlers/s3gateway/handler.go` (`Register`). Path-style
only: the first path segment is the bucket, the rest is the object key.
Errors are S3 XML error documents.

| Method           | Path                                      | S3 operation                | Notes                                                                            |
| ---------------- | ----------------------------------------- | --------------------------- | -------------------------------------------------------------------------------- |
| `GET`            | `/`                                       | ListBuckets                 | Lists bucket mappings of the credential's workspace.                             |
| `GET`            | `/{bucket}`                               | ListObjectsV2               | Supports `prefix`, `delimiter`, `continuation-token`, `max-keys` (default 1000). |
| `GET`            | `/{bucket}?uploads`                       | ListMultipartUploads        | Stub: returns an empty list (cross-request upload discovery not implemented).    |
| `HEAD`           | `/{bucket}`                               | HeadBucket                  | 200 if the bucket mapping resolves to an active account.                         |
| `PUT` / `DELETE` | `/{bucket}`                               | CreateBucket / DeleteBucket | `AccessDenied` — buckets are managed via the management API.                     |
| `GET`            | `/{bucket}/{key}`                         | GetObject                   | Streams the object from the backing connector.                                   |
| `HEAD`           | `/{bucket}/{key}`                         | HeadObject                  | `ETag`, `Last-Modified`, `Content-Type`, `Content-Length`.                       |
| `PUT`            | `/{bucket}/{key}`                         | PutObject                   | Streams through to the connector; `aws-chunked` bodies are decoded.              |
| `DELETE`         | `/{bucket}/{key}`                         | DeleteObject                | Returns 204.                                                                     |
| `POST`           | `/{bucket}/{key}?uploads`                 | CreateMultipartUpload       | Initiates a multipart upload.                                                    |
| `PUT`            | `/{bucket}/{key}?partNumber=N&uploadId=…` | UploadPart                  | `partNumber` 1–10000; `aws-chunked` supported.                                   |
| `POST`           | `/{bucket}/{key}?uploadId=…`              | CompleteMultipartUpload     | Body is the S3 `CompleteMultipartUpload` XML.                                    |
| `DELETE`         | `/{bucket}/{key}?uploadId=…`              | AbortMultipartUpload        | Returns 204.                                                                     |

Authorization on the data plane: the signed credential's workspace must own
the bucket mapping, and the backing storage account must be `active`.

## Drive categories

Authenticated workspace members can list virtual file groups with
`GET /v1/workspaces/:wsId/drive/categories?category=gallery`. Optional
`accounts` and `providers` are comma-separated account UUIDs and provider
slugs. Both filters apply together. `q` matches a case-insensitive substring
of the filename (up to 200 characters). Results retain their source account,
prefix (empty at root), provider ID where available, and Google parent ID.
No file contents are read. Shortcuts and unlinked Google results are excluded.

`gallery` includes image and video. `documents` includes PDF, document,
spreadsheet and presentation. Each file carries one of the following
categories, also usable directly as a filter. Native Google Docs, Sheets
and Slides MIME types take precedence. Otherwise the final suffix is
case-insensitive, with MIME fallback for missing or unknown suffixes.

| Category     | Suffixes                                                                               |
| ------------ | -------------------------------------------------------------------------------------- |
| pdf          | pdf                                                                                    |
| document     | doc docx txt md rtf pages odt                                                          |
| spreadsheet  | xls xlsx csv numbers ods                                                               |
| presentation | ppt pptx key odp                                                                       |
| archive      | zip rar 7z tar gz bz2 xz tgz                                                           |
| image        | png jpg jpeg gif webp svg heic bmp avif heif tif tiff                                  |
| video        | mp4 mov avi mkv webm m4v mpg mpeg                                                      |
| audio        | mp3 wav ogg flac m4a aac opus                                                          |
| code         | js jsx ts tsx json go py rb rs java html css scss sh yml yaml toml sql c cpp h php xml |
| other        | No recognized suffix or MIME type                                                      |

Organization owners and admins can add `pool_id` to list only files below a
storage pool's folder, through its member accounts. `category` is then
optional. Their entries also carry `pools` (`id` and `name`). Other members
get 403 for `pool_id` and never see `pools`. Matching uses Google folder IDs
stored during indexing, so no request here contacts Google. Accounts indexed
before this existed are listed again, and report `indexing` until complete.

Pass `metadata.next_cursor` as `cursor` with unchanged filters until it is
empty. A page can contain zero matches and still have a continuation.
Accumulate `partial` and `failed_accounts` across pages. Listings follow
account ID and provider traversal order. Concurrent storage changes can
affect subsequent pages. The client sorts loaded results for the timeline.

Each request visits up to eight provider pages within a 15-second budget,
with a five-second timeout per listing. Local and SMB read the current
directory in name order and resume after the last name. Pending paths and
tokens are limited to 128 KiB per cursor. Overflow marks results partial
and skips the rest of that account. Cursors are process-local for up to
15 minutes (512 most recent positions per server). Use session affinity
with multiple instances. On invalid or expired cursor (HTTP 400), restart
the listing. Changes to account configuration can invalidate cursors.
