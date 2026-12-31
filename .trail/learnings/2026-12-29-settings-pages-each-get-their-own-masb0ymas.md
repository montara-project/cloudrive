---
title: "Settings pages each get their own URL path, never a tab query, and share the dashboard header"
author: Masb0ymas
date: 2026-12-29
branch: dev
cost: { minutes: 16, tokens: 231585 }
id: l-8fe11426
scope: repo
status: active
src: agent
touches:
  - apps/docs/content/docs/backend/s3-gateway.mdx
  - apps/docs/content/docs/frontend/index.mdx
  - apps/docs/content/docs/frontend/routing.mdx
  - apps/web-ui/src/assets/backblaze.webp
  - apps/web-ui/src/assets/mega.webp
  - apps/web-ui/src/assets/storage-setup.webp
  - apps/web-ui/src/assets/terabox.webp
  - apps/web-ui/src/components/block/auth/login-fallback.tsx
  - apps/web-ui/src/components/block/auth/login-gate.tsx
  - apps/web-ui/src/components/block/auth/login-section.tsx
---

## Decided
The user wants every settings page on its own path, not a tab chosen by a query parameter: with tabs, all panels shipped in one bundle and the breadcrumb was right on only some pages. Account pages are nested under account; every other page sits directly under settings, following the two example URLs the user gave.
The settings header must match the dashboard header, with the same upload, indexing and theme actions and the same search position. Do not add settings-only variants.
Old tab links and the old top-level pages redirect, so bookmarks keep working. Sub-views inside a page still use the view query parameter.

In the code: `apps/web-ui/src/data/settings-menu.ts` is the single list behind the sidebar, breadcrumb and legacy redirect. A new page needs an entry there plus a route file in `apps/web-ui/src/routes/(dashboard)/settings/`.

## Tried and ruled out
A fixed right margin to re-centre search on settings pages: search still moved with the breadcrumb length. Equal-width side columns in the header replaced it.
Showing the group name in the breadcrumb at every width: it squeezed search to about 129px at 768px wide, so the group appears only from the xl breakpoint.

## Watch out
Between about 1280px and 1440px, search still shifts a little on pages with long breadcrumbs.
A settings link in the breadcrumb matches every settings page by prefix, so it needs exact matching or two crumbs are announced as the current page.
Running the whole web test folder at once reports 3 failures and 2 errors about missing react-query exports. They predate this work, and the affected files checked pass when run alone.
