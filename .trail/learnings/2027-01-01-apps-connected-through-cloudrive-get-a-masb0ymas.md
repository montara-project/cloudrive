---
title: "Apps connected through Cloudrive get a key for one bucket, and reconnecting reuses the bucket but adds a key"
author: Masb0ymas
date: 2027-01-01
branch: dev
cost: { minutes: 5, tokens: 66523 }
id: l-ce71de77
scope: repo
status: active
src: agent
touches:
  - apps/api/.env.example
  - apps/api/cmd/api/flag.go
  - apps/api/cmd/api/routes.go
  - apps/api/cmd/api/server.go
  - apps/api/internal/config/config.go
  - apps/api/internal/handlers/s3_gateway.go
  - apps/api/internal/handlers/s3gateway/handler.go
  - apps/api/internal/models/s3.go
  - apps/api/internal/repositories/factory.go
  - apps/api/internal/repositories/s3_bucket.go
---

## Decided
- Another app (Tera Router first) gets its own bucket and a key that opens only that bucket, through a consent page and a one-time code with PKCE. The secret goes from server to server and never through the browser.
- Connecting the same storage account again reuses the bucket, so links to older files still work. It adds a new key and keeps the old ones, because two accounts of the app can belong to one Cloudrive user.
- Deleting a bucket deletes its limited keys. SET NULL would have turned a limited key into one for the whole workspace.
- The exempt addresses also skip the automatic block on the S3 gateway only: one app server signs for all its users, so a few revoked keys would block everyone. Sign-in keeps the strict rule.
- The S3 gateway never blocks an address by itself. This replaces the earlier rule that only the exempt addresses skip the block. Keys are random and cannot be guessed, so the block only hit innocent users: a chat with ten dead image links, or one dead key of a connected app, blocked everyone behind that address. The manual deny list and the limit on failed requests stay. Password sign-in keeps its automatic block.
- Removing a member revokes the workspace keys they made. Keys of connected apps check the owner or admin role on each request instead, so they work again when the role returns.
- A failed lookup at the gateway answers 500 and is logged. Only a missing key or bucket answers 403 or 404.
- A new connection deletes that user's keys for the same bucket that were never used and are older than five minutes.

## Tried and ruled out
- Passing the request through each sign-in redirect: there are many of them, and a magic link opens a new tab. The request is kept in localStorage and resumed at the one gate where every sign-in ends.
- Leaving only presigned links out of the block: a dead key that the app's server signs with still blocked all its users unless the server was listed as exempt.

## Watch out
- An address blocked by failed sign-ins gets 403 on the whole API, and the consent page then says that the app cannot connect.
- A bad signature and a blocked address both answer 403 at the gateway. Compare the body: XML for a bad signature, plain "AccessDenied" for a block.
- Go suites need one fresh database per package and a temporary folder without symlinks.

In the code: `apps/api/internal/handlers/connect.go`, `apps/api/docs/connect.md`, `apps/web-ui/src/lib/connect-request.ts`, `CONNECT_APPS`, `RATE_LIMIT_EXEMPT_IPS`.
- Revoking on removal also stops sync jobs that run with a key of the removed person. The dialog says so.
- The typed not-found errors are made fresh each time, so errors.Is with the sentinel does not match them. Compare the kind.

In the code: apps/api/cmd/api/server.go, internal/handlers/s3gateway (whenMissing), internal/repositories/organization_member.go, internal/repositories/s3_credential.go (DeleteUnused).
