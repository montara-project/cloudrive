---
title: Client IP needs every proxy hop in TRUSTED_PROXIES; IP auto-block counts only password sign-in
author: Masb0ymas
date: 2026-10-25
branch: dev
cost: { minutes: 17, tokens: 107608 }
id: l-9459dded
scope: repo
status: active
src: agent
touches:
  - apps/docs/content/docs/backend/configuration.mdx
  - apps/server/cmd/api/flag.go
  - apps/server/cmd/api/server.go
  - apps/server/internal/config/config.go
  - apps/server/internal/middlewares/ipblock.go
  - apps/server/internal/middlewares/ipblock_test.go
  - apps/docs/content/docs/deployment.mdx
  - apps/server/cmd/api/server_test.go
  - apps/server/internal/middlewares/spa.go
  - CHANGELOG.md
---

## Decided
- `c.IP()` uses Fiber's EnableIPValidation (apps/server/cmd/api/server.go): it walks X-Forwarded-For from the right and returns the first hop not in TRUSTED_PROXIES. Behind Cloudflare -> reverse proxy, Cloudflare's ranges must be in TRUSTED_PROXIES, or every client resolves to a Cloudflare edge IP (and the limiter / IP block key on that edge).
- IP auto-block (internal/middlewares/ipblock.go) counts only POST /api/v1/auth/email-password/sign-in 401s on the API and 403s on the S3 gateway.

## Tried and ruled out
- Counting every 401: the SPA's /api/v1/me probe and expired sessions return 401, so signed-out visitors would get banned. Magic-link and bearer tokens are long random values, not worth counting.

## Watch out
- IPBlock must be mounted before logger.New(): the logger renders chain errors into the response, so only then is the status final after c.Next().
- Trusted proxies are exempt from auto-block on purpose; banning one cuts off everyone behind it.
- Block state is in memory per process; multi-replica needs a shared store.
