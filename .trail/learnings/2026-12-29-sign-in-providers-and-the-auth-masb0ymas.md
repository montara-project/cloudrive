---
title: "Sign-in providers and the auth library upgrade: secret, storage keys and unverified emails"
author: Masb0ymas
date: 2026-12-29
branch: dev
cost: { minutes: 28, tokens: 665305 }
id: l-fd19ac98
scope: repo
status: active
src: agent
---

## Decided
- The auth library needs a base64 key of exactly 32 bytes and panics otherwise. We derive it from the existing app secret with SHA-256, which is the key older versions used internally. Stored JWT signing keys stay readable and nobody has to change their secret.
- Every built-in sign-in provider is listed and disabled by default. The library enables any provider whose credentials it finds in the environment, and the Dropbox storage credentials would silently have turned on Dropbox sign-in.
- Microsoft emails are never trusted, because an Entra admin can set any address. New Microsoft and GitHub users confirm their email before getting a session.
- Links made before the email was verified are removed when another provider signs in or a magic link is requested. Without that, a stranger could link first and get in once the real owner verifies.

## Tried and ruled out
- Checking only "is this user's email verified" at sign-in. It passes for the stranger as soon as the owner uses a magic link.

## Watch out
- Upgrading from 1.46 rejects tokens issued before it, so everyone signs in again once.
- A callback URL on plain http outside localhost makes the library refuse to boot; that provider is left off instead.

In the code: `apps/api/cmd/api/oauth.go` (`authulaSecret`, `oauthProviders`, `verifiedEmailGate`, `unlinkUnverified`), Authula v1.52.0.
