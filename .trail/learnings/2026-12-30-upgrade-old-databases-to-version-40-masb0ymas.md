---
title: Upgrade old databases to version 40 before switching migration histories
author: Masb0ymas
date: 2026-12-30
branch: dev
cost: { minutes: 83, tokens: 1458321 }
id: l-2a0c7410
scope: repo
status: active
src: agent
touches:
  - apps/api/internal/lib/migrate.go
  - apps/api/scripts/reconcile_dev_33_34.sql
  - AGENTS.md
  - ".agents/skills/authula/SKILL.md"
  - ".agents/skills/authula/references/custom-plugins.md"
  - ".agents/skills/authula/references/extending.md"
  - ".agents/skills/authula/references/plugins.md"
  - ".agents/skills/authula/references/routing-and-security.md"
  - ".agents/skills/authula/references/setup.md"
  - ".agents/skills/postgres-best-practices/SKILL.md"
---

## Decided
Use version 40 as the handoff. The maintainer chose a clean set of paired creation scripts and requires older installations to finish with the previous release first.
Work that calls a storage provider under a cross-replica lock goes through one helper. It caps how many connections such locks may hold, because each holder needs a second connection to finish. The idle transaction limit is longer than the longest such call, otherwise Postgres drops the lock halfway.

In the code: `tryProviderLock` in `internal/handlers/provider_lock.go`, limits in `connectDB` in `cmd/api/db.go` (2min idle, cleanup may hold a lock for 90s). Migrations skip these limits on purpose.
The maintainer asked for index changes to live in the script that creates the table, because the schema has only been tested locally. A follow-up migration was written first and then removed.

In the code: the indexes are in `apps/api/migrations/000004`, `000006`, `000007`, `000030` and `000034`. The last version stays 40.
- The user wants every connected cloud account usable as an S3 bucket, but only after an owner or admin enables it. An access key covers the whole workspace. The target clients are aws-cli sync and rclone.
- A failed folder fails the whole listing, because `sync --delete` removes whatever a short listing leaves out.
- Multipart parts wait on the gateway's disk for accounts without an S3 API. Clients send parts in parallel, and Dropbox and OneDrive accept them only in order.

## Tried and ruled out
Keeping a second embedded history would leave two meanings for the same version numbers. Forcing a version skips the old data migrations.
Indexes on every unindexed foreign key. Hard deleting one storage account took 29 ms without them and 35 ms with them on seeded data, so they only cost writes.
A separate version 41 that only dropped and added indexes. It gave exactly the same schema, with one more step to maintain.
- Reusing cached folders for any later page of a listing. A second listing within a minute then showed a folder as the first one saw it and missed new files. Only folders on the path of the page token may come from the cache.
- Ignoring write conditions that the gateway cannot check. `aws s3 cp --no-overwrite` then overwrote the file, so they are refused.

## Watch out
In the code: apps/api/internal/lib/migrate.go checks the old shapes before a step can mark the database dirty. The old dev versions 33 and 34 require apps/api/scripts/reconcile_dev_33_34.sql followed by the previous release at 5e83162. Compare PostgreSQL 18 schema dumps at version 40 when changing the baseline.
`TestCategoryDrivesPostgres` fails when the database clock is a few ms ahead of the host clock, since Go compares `next_at` with its own time. A 10 ms tolerance in a scratch copy made it pass every time. It is not a sign of a broken change.
A database already at version 40 does not pick up such edits. Reset it. Once a shared or production database exists, add a new migration instead.

Seven category tests fail when the Docker database clock runs about 1 ms or more ahead of the Mac, because Go compares the stored `next_at` with its own time. They fail the same way on the older schema, so check the clock difference before blaming a change.

In the code: `time.Until` in `category_drives.go` and `category_worker.go`; the tests include `TestCategoryDrivesPostgres`, `TestCategoryPools` and `TestCategoryQuietPostgres`. They need `TEST_EDIT_DSN`; without it they skip and look like a pass.
- rclone needs `--update --use-server-modtime`, because the gateway does not store the client's file time.
- Docker on macOS can show a changed file time late, which looks like a sync that missed a change.
- Real Google Drive, Dropbox and OneDrive accounts were not tested, only fake HTTP servers.
- In the code: `gatewayTree` in `gateway_tree.go` and `gateway_objects.go`, and `TestRealClients` run with `TEST_S3_CLIENTS=1`.
