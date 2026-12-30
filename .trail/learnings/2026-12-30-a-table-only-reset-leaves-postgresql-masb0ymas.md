---
title: A table-only reset leaves PostgreSQL functions behind
author: Masb0ymas
date: 2026-12-30
branch: dev
id: l-c50d0b64
scope: repo
status: active
src: agent
touches:
  - apps/api/Makefile
  - apps/api/cmd/migrate/flag.go
  - apps/api/migrations/000015_storage_account_usage.up.sql
  - apps/api/migrations/000016_category_index.up.sql
  - apps/api/migrations/000017_category_file_count.up.sql
  - apps/api/migrations/000018_category_sources.up.sql
  - apps/api/migrations/000025_category_dedupe.up.sql
  - apps/api/migrations/000027_storage_capacity.up.sql
  - apps/api/migrations/000037_category_paths.up.sql
  - design/cloudrive.pen
---

## Decided
Replay the original migrations with replaceable permanent functions. A later migration cannot fix a failure that prevents startup halfway through the sequence.

## Tried and ruled out
Removing tables in a disposable database reproduced the duplicate function error. Repairing just the first function leaves the next one to fail. Triggers disappear with their tables, while the functions they call survive.

## Watch out
In the code: apps/api/migrations/000015_storage_account_usage.up.sql was the first failure. Only after verifying the failed migration rolled back, use the previous completed version for recovery. The Go flag parser stops at the first positional argument. The old Make recipe passed force before --version and silently used -1 instead of 14. Test recovery against a disposable database and compare with a fresh schema.
