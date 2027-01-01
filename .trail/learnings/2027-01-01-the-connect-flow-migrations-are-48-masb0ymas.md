---
title: "The connect flow migrations are 48 and 49, and old dev databases upgrade by themselves"
author: Masb0ymas
date: 2027-01-01
branch: dev
cost: { minutes: 12, tokens: 86570 }
id: l-6881fb9e
scope: repo
status: active
replaces: l-7d7ac0c6
src: agent
touches:
  - apps/api/internal/lib/migrate.go
---

## Decided
- main took 42 to 47 first, so the connect flow moved from 42 and 43 to 48 and 49.
- The migrator sets a dev database that ran the old numbers back to 41. The next upgrade adds what main has at 42 to 47 and keeps connected keys. No manual step is needed.
- CI runs the Go tests with PostgreSQL. A pull request that holds one number twice fails there. The handler tests get their own database.

## Tried and ruled out
- Only renaming the files: such a database would continue at 44, skip main's 42 and 43 without an error, and then fail at 48.
- One test database for every package: packages run in parallel and remove each other's rows.
- The MinIO images for the gateway test: they can no longer be pulled without an account, so the test uses RustFS.

## Watch out
- 48 and 49 use IF NOT EXISTS for these databases only. Do not copy that into new migrations.
- On a Mac, seven category tests fail when the Docker clock runs ahead of the Mac. Run them again or restart Docker; a Linux runner shares one clock.
- New ways into the S3 buckets, as WebDAV was, must check keys limited to one bucket. Git merges such a gap without a conflict.

In the code: apps/api/internal/lib/migrate.go, devConnectUpgrade in migrate_test.go, `opens` in internal/handlers/s3gateway/handler.go, .github/workflows/go-test.yml.
