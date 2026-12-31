---
title: "Ignore the waitForRepaint error in the dev overlay: it comes from the Pen design app, not our code"
author: Masb0ymas
date: 2026-12-11
branch: dev
cost: { minutes: 11, tokens: 151445 }
id: l-5dd75632
scope: repo
status: active
src: agent
touches:
  - apps/main-web/components/landing/sections.tsx
  - scripts/file-size-rules.ts
  - design/cloudrive.pen
  - design/generated-1.png
  - design/generated.png
  - design/images/app.cloudrive.us.ci/eaf0037a7127353d.png
  - design/images/cloudrive.us.ci/eaf0037a7127353d.png
  - design/scripts/contours.js
  - design/scripts/flow-field.js
  - design/scripts/press-sheet.js
---

## Decided
The dev error "Cannot read properties of undefined (reading 'waitForRepaint')" in main-web is not fixed in this repo. It comes from Pen.app's integrated browser: after the element picker is used, its capture() calls window.__pencil.waitForRepaint() before re-injecting window.__pencil. If the page reloaded in between (Vite reload, navigation), the global is undefined. Pen swallows the rejection, but the vinext dev error overlay catches the window 'error' event and shows it. It never happens in production. Dismiss the overlay or reload the page in Pen's browser.

## Tried and ruled out
A dev-only listener in main-web that hides errors mentioning __pencil/waitForRepaint from the vinext overlay: rejected, since it puts Pen-specific code in the product to hide a third-party bug. The real fix belongs upstream in Pen (call ensurePageApi before settlePickerTeardown, or use pageApiQuery in waitForPageRepaint).

## Watch out
Separately: the giant "cloudrive" footer wordmark (160px, leading 0.85) made Chromium count the font's content box (~218px) as scroll overflow, adding 17px of light body background below the footer. The footer needs overflow-hidden.

In the code:
- Pen.app bundle: /Applications/Pen.app/Contents/Resources/app.asar, src/web-contents.ts (capture, settlePickerTeardown, waitForPageRepaint)
- vinext overlay: apps/main-web/node_modules/vinext/dist/client/dev-error-overlay.js (window 'error' / 'unhandledrejection' listeners)
- Footer: apps/main-web/components/landing/sections.tsx, <footer className="overflow-hidden ...">
