---
title: "CI runs on Avrea runners, but keeps this repo's own workflow hardening"
author: Masb0ymas
date: 2026-12-25
branch: dev
cost: { minutes: 11, tokens: 252334 }
id: l-11c70158
scope: repo
status: active
src: agent
touches:
  - ".github/actionlint.yaml"
  - ".github/workflows/react-doctor.yml"
  - ".github/workflows/release-prepare.yml"
  - ".github/workflows/release-publish.yml"
  - ".github/workflows/release.yml"
  - ".github/workflows/security-audit.yml"
  - apps/docs/content/docs/deployment.mdx
  - apps/api/cmd/api/routes.go
  - apps/api/cmd/api/authula.go
  - apps/web-ui/src/components/layout/header-actions.tsx
---

## Decided
- The GitHub workflows follow the tera-router-provider ones: every job runs on Avrea's default runner and Docker builds use Avrea's cache.
- Hardening that exists only here stays, because this repo is public: the react-doctor action pinned to a commit, the release input passed through an environment variable, and installs in the release jobs that skip scripts and husky.
- The API address is still read when the web container starts, so the reference's required API address variable was not ported.
- Four custom rules were drafted for the Cloudflare zones: block requests without credentials, block unknown API routes, block unknown web routes, and a Managed Challenge for bots on the web pages. As of Dec 25 they are drafted, not confirmed as installed.
- Unknown routes are blocked with an allowlist instead of a list of scanned paths, because scanners change the names.
- The rules are kept out of this repository because it is public.
- They use no regex and fit the Free plan's five rules.

## Tried and ruled out
- Copying the reference files over as they are: that would undo the hardening above and bring back the build-time API address.
- Managed Challenge on the API and S3 hosts: fetch calls and S3 clients cannot solve a challenge page. Turnstile is the tool for the sign-in endpoints.
- Requiring a token on every API call at the edge: CORS preflights carry none, and a Cloudflare refusal has no CORS headers, so an expired session shows "Network error" instead of going to sign-in.

## Watch out
- Avrea's docs do not mention public repositories. house-of-wizard, public and in the same organization, runs on it successfully.
- The Turnstile site key is baked into the web bundle at build time, unlike the API address. Without the build argument the login page has no widget.

In the code: .github/workflows/*.yml, .github/actionlint.yaml, apps/web-ui/deploy/Dockerfile, VITE_TURNSTILE_SITE_KEY (repository variable).
- Every new API route or web page must be added to the allowlist, or Cloudflare blocks it and the API log shows nothing.
- The contact and waitlist forms call API routes that do not exist, and the Invite button copies a link to a page that does not exist.
- The S3 gateway answers 500, not 403, to requests without credentials, so the IP auto-block does not count them.
- Turn Turnstile on in the API only after a web image built with the site key is live, or sign-in is refused.

In the code: apps/api/cmd/api/routes.go, routeMappings in apps/api/cmd/api/authula.go, apps/web-ui/src/routes, apps/main-web/app, INVITE_URL in apps/web-ui/src/components/layout/header-actions.tsx, POST /v1/contact and /v1/waitlist in apps/main-web/components, TURNSTILE_ENABLED.
