---
title: Keep released migration numbers when branches overlap
author: Masb0ymas
date: 2026-12-30
branch: dev
id: l-6756f69b
scope: repo
status: active
src: agent
touches:
  - apps/api/cmd/api/flag.go
  - apps/api/cmd/api/routes.go
  - apps/api/cmd/api/s3_endpoint_test.go
  - apps/api/cmd/api/server.go
  - apps/api/internal/dtos/s3.go
  - apps/api/internal/handlers/balance_ownership.go
  - apps/api/internal/handlers/balance_plan.go
  - apps/api/internal/handlers/category_dedupe_test.go
  - apps/api/internal/handlers/category_drives.go
  - apps/api/internal/handlers/category_indexbench_test.go
---

## Decided
Keep the sequence already used by main. When two branches migrate the same version to different schemas, verify upgrades from both branches with data present. Only the old dev schema needs reconciliation.

## Tried and ruled out
Git merged differently named SQL files without conflicts, but the embedded migration loader rejected the repeated versions. Renumbering alone leaves existing dev databases skipping the tables that main created at those versions.

## Watch out
In the code: Before starting the merged API on a pre-PR #27 dev database at 33 or 34, stop the API and run apps/api/scripts/reconcile_dev_33_34.sql once. It matches clean dev schemas and returns their migration marker to 32. The normal upgrade then installs the pool tables and preserves existing preferences and presets at 39 and 40. Main databases and fresh installs need no manual step.
