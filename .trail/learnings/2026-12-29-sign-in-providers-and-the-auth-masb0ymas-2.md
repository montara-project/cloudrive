---
title: "Sign-in providers and the auth library upgrade: secret, storage keys and unverified emails"
author: Masb0ymas
date: 2026-12-29
branch: dev
cost: { minutes: 12, tokens: 112371 }
id: l-0d6314e2
scope: repo
status: active
replaces: l-fd19ac98
src: agent
touches:
  - apps/web-ui/public/static/images/onboarding-cloud-folder.jpg
  - apps/web-ui/src/components/block/onboarding/onboarding-gate.tsx
  - apps/web-ui/src/components/block/onboarding/onboarding-wizard.tsx
  - apps/web-ui/src/components/block/onboarding/step-referral.tsx
  - apps/web-ui/src/components/block/onboarding/stepper.tsx
  - apps/web-ui/src/routes/onboarding/index.tsx
  - apps/api/.env.example
  - apps/api/cmd/api/authula.go
  - apps/api/cmd/api/flag.go
  - apps/api/cmd/api/oauth.go
---

## Decided
- The auth library needs a base64 key of exactly 32 bytes and panics otherwise. We derive it from the existing app secret with SHA-256, which is the key older versions used internally. Stored JWT signing keys stay readable and nobody has to change their secret.
- Every built-in sign-in provider is listed and disabled by default. The library enables any provider whose credentials it finds in the environment, and the Dropbox storage credentials would silently have turned on Dropbox sign-in.
- Microsoft emails are never trusted, because an Entra admin can set any address. New Microsoft and GitHub users confirm their email before getting a session, and the emailed link works only in the browser that started the sign-in.
- Whoever proves an address evicts everything attached to the unverified user before: other accounts, the password and sessions.
- The database query library stays on 1.2 until the auth library supports 1.3. Version 1.3 changed counts and limits from int to int64, so the newest auth library no longer compiles.
- The C runtime behind the SQLite driver stays on the exact version that driver's own module file names, not the latest.

## Tried and ruled out
- Checking only "is this user's email verified" at sign-in. It passes for a stranger as soon as the owner uses a magic link.
- Removing only the GitHub and Microsoft links. A stranger's password sign-up survived.
- Telling new users apart by "created in the last minute". A stranger's user made just before the owner arrives looks new, so nothing was evicted.
- Letting any click on the verification link count. The owner, or a mail scanner, would approve the stranger.

## Watch out
- Upgrading from 1.46 rejects tokens issued before it, so everyone signs in again once.
- Newer versions look up emails in lowercase only. Stored emails are lowercased at boot; two that differ only in case are left alone and logged.
- A callback URL on plain http outside localhost makes the library refuse to boot; that provider is left off instead.

In the code: `apps/api/cmd/api/oauth.go`, `apps/api/cmd/api/unverified_users.go`, Authula v1.52.0.
- Updating everything at once bumps both again. Put them back afterwards.
- The storage gateway end-to-end test cannot pull its server image, and it reports a pass when the pull error mentions docker, because it skips. Run it verbosely, with an image that can be pulled, before trusting it.

In the code: `apps/api/go.mod`; `go get -u -t ./...`, then `go get` for `github.com/uptrace/bun` and its `dialect/*` and `extra/bundebug` modules at v1.2.18, and `modernc.org/libc` at the version in `modernc.org/sqlite`'s go.mod (v1.80.1 for sqlite v1.64.0). Auth library: Authula v1.52.0. Test: `TestGatewayEndToEnd`; `bitnamilegacy/minio` worked with `MINIO_ROOT_USER` and `MINIO_ROOT_PASSWORD` set and no command.
