---
title: "Only a rejected token signs the user out, never a busy or unreachable server"
author: Masb0ymas
date: 2026-12-31
branch: dev
cost: { minutes: 27, tokens: 388856 }
id: l-367caea0
scope: repo
status: active
src: agent
touches:
  - apps/web-ui/src/lib/auth/refresh.ts
  - apps/web-ui/src/components/block/drive/drive-destination-picker.tsx
  - apps/web-ui/src/components/block/drive/drive-destination.tsx
  - docker-compose.yml
  - apps/web-ui/public/drive-media.js
  - apps/web-ui/src/components/block/drive/preview-media.tsx
  - apps/api/cmd/api/routes.go
  - apps/web-ui/deploy/nginx.conf
---

## Decided
- The web app treats only a 401 as "signed out". Rate limits, server errors and network failures keep the session and try again. Before, one failed session check sent people to the sign-in page, and a page refresh brought them back.
- Tabs take turns when they renew the session, because the auth library accepts each refresh token once and deletes the whole session on a late second use.
- A session check is reused for five minutes. Checking more often adds no safety: the API only checks the token's signature and expiry, so a revoked session ends at the next renewal anyway.
Creating a folder asks for the name and the location in one dialog. The user reported the browser prompt as wrong: it opened after the destination dialog and took them out of the form they were in.

The dialog stays open until the server has created the folder, so a refusal such as a name that already exists does not lose the typed name.

In the code: the drive destination picker takes `naming`; the S3 target folder picker shows a name form in its own dialog. Both use `useAppForm` with `PoolItemNameSchema`. `run` in `useDriveActions` answers true or false so the dialog knows whether to close.
- Upload progress shows as one toast at the bottom right, on every page. The user rejected the panel under the page content. It stays while files run or need a choice, and closes by itself five seconds after everything succeeded.
- Rename, move and delete now use the app's own dialogs too. This replaces the note below that says they still use browser prompts.
- Creating a folder from the dashboard does not become the destination of the next upload, because the dashboard does not show which destination it remembers.

In the code: `upload-toast.tsx` wraps the drive, pool and virtual pool lists; `drive-entry-dialogs.tsx` holds rename and move; the destination picker takes `task` in place of `naming`.
Fix this in Cloudflare, not in the app or the compose file. A Skip rule placed first lets through the media service worker, the S3 settings request and the whole S3 gateway host. S3 clients cannot solve a browser challenge.

In the code: `apps/web-ui/public/drive-media.js` (registered by `apps/web-ui/src/components/block/drive/preview-media.tsx`), `/v1/s3/config` in `apps/api/cmd/api/routes.go`, and every path on the S3 host.

## Tried and ruled out
- Showing the remembered user as placeholder data. The query library drops placeholder data when the first check fails, so the gate still saw nobody signed in. It has to be initial data with an old date.
- Removing the cached session on sign-out. Mounted pages do not notice a removed query and the dashboard stayed open without any token.
Making the whole confirm step wait for form validation: uploads confirm in the same dialog, and browsers open a file chooser only during the click. Only the naming case goes through the form's async submit.
- Setting the position on the upload toast itself. The toast library stacks toasts per position value, so a toast without one was drawn on top of the upload list. The position is set once on the toaster.
- A missing `media-src` in `apps/web-ui/deploy/nginx.conf`: media plays from a same-origin service worker URL, so `default-src 'self'` already allows it.
- Publishing port 9000 from `docker-compose.yml`: Traefik reaches it over the Docker network.
- The released v0.9.0 images: with a separate API origin, video and audio played in Chrome and the S3 settings loaded.

## Watch out
- Browsers offer Web Locks on https and localhost only. On plain http, two tabs can still sign the user out.

In the code: `apps/web-ui/docs/auth.md`, `apps/web-ui/src/lib/auth/refresh.ts`, `apps/web-ui/tests/auth-refresh.test.js`.
Rename and move still use `window.prompt`, and delete uses `window.confirm`, in `drive-actions.tsx`. They were outside this request and the user has not decided on them yet.

The S3 picker sits inside the bucket form. React passes submit events through portals, so the inner form must stop propagation or the bucket form submits too.
- Leaving the page still cancels plain drive uploads, as before. Only pool uploads continue on other pages.
- The Google access panels still use `window.confirm`, in `access703-panel.tsx` and `access703-drives.tsx`.
- "Preview unavailable" for video and audio only, while images and PDF work, points at the service worker file. Blocking just that file reproduces it.
- "Could not load S3 settings" means the request failed. A missing endpoint shows a different message.
- Playwright's bundled Chromium has no H.264, so test MP4 previews with real Chrome.
