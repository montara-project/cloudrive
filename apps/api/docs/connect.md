# Connect flow

Lets another app store files in a user's cloud storage without copying keys by hand. The app gets
its own bucket and an access key that opens only that bucket.

## Register an app

`CONNECT_APPS` holds comma-separated `client_id|name|redirect_uri` entries. Empty turns the flow off.

```dotenv
CONNECT_APPS=tera-router|Tera Router|https://app.example.com/settings/storage
```

- The redirect address must match exactly. To allow two addresses, add two entries with the same
  `client_id`. Plain `http` works for `localhost` and `127.0.0.1` only.
- The name is shown to the user, becomes the folder in their storage and labels the access key.
  Renaming an app gives users a new bucket when they connect again. Two client ids cannot use the
  same name, because they would share the folder.
- The S3 gateway must be on, with `S3_PUBLIC_ENDPOINT` and `S3_REGION` set. With
  `S3_GATEWAY_MODE=internal` apps get `S3_INTERNAL_ENDPOINT`, and the API logs a warning at start.
- Add the address of the app's server to `RATE_LIMIT_EXEMPT_IPS`. It calls for all its users, and
  without the exemption only 30 of them can connect in a minute.

## Steps

1. The app opens `WEB_URL/connect` with `client_id`, `redirect_uri`, `state`, `code_challenge` and
   `code_challenge_method=S256`.
2. The web app asks `GET /v1/connect/app` whether the app is registered. It never redirects to an
   address that this call refused.
3. The user picks a storage account and allows the connection. `POST /v1/connect/authorize` needs an
   organization owner or admin and returns a code.
4. The browser returns to `redirect_uri` with `code` and `state`, or with `error=access_denied`.
5. The app's server sends the code and the PKCE verifier to `POST /v1/connect/token`:

   ```json
   {
     "client_id": "tera-router",
     "redirect_uri": "https://app.example.com/settings/storage",
     "code": "…",
     "code_verifier": "…"
   }
   ```

   `data` holds `endpoint`, `region`, `bucket`, `access_key_id` and `secret_access_key`.

## Rules

- A code works once and for five minutes. A wrong verifier uses it up too. Only its SHA-256 hash is
  stored, in `connect_grants`.
- There is no client secret. PKCE proves that the caller started the flow, and the registered
  address decides who receives the code.
- The bucket and the key are created when the code is exchanged. The secret is in that response
  only, never in the browser.
- Roles are checked again at the exchange, because the user may have lost access in between.
- Connecting the same account again reuses the bucket, so links to saved files keep working. It adds
  a key and keeps the old ones: two accounts of the app can belong to one Cloudrive user.
- The key works only while the user who connected is an owner or admin of the organization. It stops
  when they are removed or demoted, and works again when the role returns.
- The gateway never blocks an address automatically. Keys are random and cannot be guessed, while a
  chat with many dead image links, or one dead key of the app, would block innocent users.
  `BLOCKED_IPS` and the limit of 600 failed requests a minute still apply.
- The next connection deletes keys of the same user and bucket that were never used and are older
  than five minutes. An app should therefore test its key right after the exchange.
- A key is revoked in Settings, S3 Gateway. Deleting the bucket mapping deletes its keys and keeps the files.

## Return after sign-in

Sign-in and provider callbacks end on a dashboard page. The web app therefore keeps the request in
`localStorage` for 30 minutes, and `DashboardGate` sends the user back to `/connect`. A magic link
opens in a new tab, which is why `sessionStorage` is not enough. A link opened in another browser
ends on the dashboard, and the user starts again from the app.

A user without an organization gets one named "Personal", with a workspace of the same name, and
skips the onboarding survey.
