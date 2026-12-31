---
title: "Pin cf and the Cloudflare Vite plugin to a matching pair, or Worker deploys fail"
author: Masb0ymas
date: 2026-12-02
branch: dev
cost: { minutes: 28, tokens: 137308 }
id: l-951c718e
scope: repo
status: active
src: agent
touches:
  - apps/api/go.mod
  - apps/api/go.sum
  - bun.lock
  - package.json
  - apps/web-ui/src/config/env.ts
  - apps/web-ui/public/env.js
  - apps/web-ui/deploy/env.sh
  - apps/main-web/package.json
---

## Decided
The Cloudflare `cf` CLI and `@cloudflare/vite-plugin` must use the same `@cloudflare/build-output-utils` major line, so they are pinned exactly as a pair. The plugin writes the Build Output (`.cloudflare/output/vN`); `cf deploy` reads it and refuses an older format with "This Build Output uses the older v0 format. It was written by an out-of-date build tool."

## Tried and ruled out
Blaming the `ws` / `fflate` overrides added for `bun audit`: the deploy error is unrelated to them; the lockfile had already drifted `cf` to an rc while the plugin stayed on an old beta.

## Watch out
A caret range on `cf` (e.g. `^1.0.0-beta.5`) silently resolves to the newest rc, which needs output v1, while a pinned beta plugin still writes v0. Bump both together: check `npm view @cloudflare/vite-plugin@<v> dependencies` and `npm view cf@<v> dependencies` for the same `@cloudflare/build-output-utils` version. `apps/docs` still pins an older beta pair and will need the same treatment when it moves.

In the code:
- apps/main-web/package.json: `"@cloudflare/vite-plugin": "2.0.0-rc.7"`, `"cf": "1.0.0-rc.7"` (both use build-output-utils 1.0.0-rc.6)
- Verify without deploying: `cd apps/main-web && npx vite build && npx cf deploy --prebuilt --dry-run`
