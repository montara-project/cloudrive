# Session in the browser

The API accepts bearer tokens only. The access token lives 15 minutes, the refresh token 7 days.
Both are cookies, so all tabs share them.

## Signed out or unreachable

Only a 401 ends the session. A 429, a 5xx or a network error says nothing about the credentials:

- `refreshTokens` and `getSession` return `null` when the session is over and throw otherwise.
- The session query keeps its last answer after an error. Gates redirect on `null` only.
- With no known session and no answer, gates wait and the query asks again every 10 seconds.

## Refresh token rotation

The server exchanges a refresh token once. A second use gets a 401, and a use more than 10 seconds
later deletes the whole session. Tabs therefore refresh under one Web Lock, and a tab that waited
takes the pair that the other tab stored.

Browsers offer Web Locks on https and localhost only. On plain http, two tabs that refresh at the
same moment can still sign the user out.

## How often the session is checked

One `/v1/me` answer is reused for `SESSION_POLL_INTERVAL_MS`. More checks add no safety: the API
checks the signature and expiry of the token, not whether the session still exists. A revoked
session ends at the next refresh. Every request renews an expiring token by itself.

A tab checks again at once on focus when another tab signed in as a different user.
