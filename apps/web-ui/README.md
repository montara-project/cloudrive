# Cloudrive Web UI (`@cloudrive/web-ui`)

The signed-in Cloudrive dashboard SPA built with Vite + TanStack Router + TanStack Query, sharing UI primitives and hooks from `@cloudrive/shared`:

- `src/routes/index.tsx`: redirects `/` to `/dashboard`.
- `src/routes/sign-in`, `auth/callback`, `onboarding`: sign-in and first run.
- `src/routes/(dashboard)/`: the signed-in app (drive, storage accounts, S3 gateway, settings), guarded by `components/block/auth/dashboard-gate.tsx`.
- `src/routes/preview`: dev-only dashboard preview on mock data (404 in production).

In production the SPA is packaged as a standalone nginx image (`apps/web-ui/deploy/Dockerfile`) calling `apps/api` cross-origin via `API_URL`, set at container start (`deploy/env.sh` writes it to `/env.js`).

## Scripts

- `bun run dev:web` starts the dev server on :3000 (proxies `/v1` and `/health` to the API on :8080).
- `bun run build:web` builds `dist/`.
- `bun run --filter @cloudrive/web-ui preview` serves the built SPA locally.
- `bun run --filter @cloudrive/web-ui generate-routes` regenerates `src/routeTree.gen.ts` (commit it).

Environment variables are documented in `.env.example`.
