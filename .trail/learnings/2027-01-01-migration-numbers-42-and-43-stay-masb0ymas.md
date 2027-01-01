---
title: "Migration numbers 42 and 43 stay until one branch reaches main, and the Go tests now run in CI"
author: Masb0ymas
date: 2027-01-01
branch: dev
cost: { minutes: 30, tokens: 279740 }
id: l-7d7ac0c6
scope: repo
status: active
src: agent
---

## Decided
- The dev and dydev branches both use migration 42 and 43 for different tables. Nothing was renumbered: the branch that reaches main second takes the next free numbers.
- CI now runs the Go tests with PostgreSQL. A pull request that holds one number twice fails there.
- The handler tests get their own database, apart from the one the other packages use.

## Tried and ruled out
- Giving dev the numbers after dydev's now: if dev is released first, released databases would skip dydev's lower numbers.
- One database for every package: packages run in parallel and remove each other's rows.
- The MinIO images for the gateway test: they can no longer be pulled without an account, so the test uses RustFS.

## Watch out
- A database that already ran dev's 42 and 43 needs a manual step once the numbers change, as with 33 and 34.
- On a Mac, seven category tests fail when the clock of the Docker VM runs ahead of the Mac. One second is enough. Run them again or restart Docker; a Linux runner shares one clock.

In the code: .github/workflows/go-test.yml, apps/api/migrations, internal/handlers/category_worker.go (`step` compares PostgreSQL's now() with time.Now()), internal/handlers/s3gateway/gateway_test.go.
