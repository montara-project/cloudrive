---
title: Gallery thumbnails use day-stable signed URLs so the browser cache works
author: Mahdy
date: 2027-01-01
branch: dydev
cost: { minutes: 2, tokens: 12339 }
id: l-e038f8f4
scope: repo
status: active
src: agent
---

## Decided
- The category listing (`signThumbnails` in `thumbnail.go`) returns a signed `thumbnail_url` per Google file, so tiles need no signing request each. Signing one by one would double the requests.
- The signature expiry is rounded to the UTC day (valid 24 to 48 hours), because the 15 minute media URLs change on every listing and would never hit the browser cache.
- A 304 is sent only after Google confirmed the file is still readable, so turning off downloads also blocks revalidation.
- Thumbnails have their own rate limit in `apiLimit`, because one screen of tiles would use up the 100 requests a minute that all other calls share.

## Ruled out
- Storing Google's thumbnail link: it is temporary and must not reach the browser.
