# Connect cloud drives in Storage settings

An organization owner or admin can open **Settings → Storage → Providers → Add provider**, select one or more services, and choose **Add provider**. Each choice is scoped to the current workspace. Adding a provider saves no credentials. Use **Connect** or **Link folder** to set up access.

| Service                                     | How Cloudrive reaches the files                                                                                                                                                                   |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Proton Drive](https://proton.me/drive)     | [rclone protondrive](https://rclone.org/protondrive/) through the S3 gateway below. The backend is in beta.                                                                                       |
| [pCloud](https://www.pcloud.com/)           | [rclone pCloud](https://rclone.org/pcloud/) through the gateway. Select the correct data region when authorizing the remote.                                                                      |
| [MEGA](https://mega.io/)                    | Use [rclone MEGA](https://rclone.org/mega/) for ordinary Cloud Drive files. For [MEGA S4](https://github.com/meganz/s4-specs), enter the S4 bucket, endpoint, region and S4 access keys directly. |
| [TeraBox](https://www.terabox.com/)         | An externally synced or exported folder via SMB or Local. Direct sign-in would require [developer integration](https://www.terabox.com/integrations).                                             |
| [CloudGate](https://www.cloudgate-app.com/) | An externally maintained folder via SMB or Local. Cloudrive has no direct CloudGate sign-in or sync.                                                                                              |

## Run a private rclone gateway

On the machine running the Cloudrive API, install [rclone](https://rclone.org/downloads/) and run `rclone config`. Create a remote called `drive` using the backend in the table. Complete sign-in in rclone. Keep its configuration private. The API host and gateway have access to file contents, including decrypted files from encrypted drives.

1. Choose a dedicated directory for a single workspace. Each immediate subfolder becomes a bucket, and credentials grant access to all of them. To create a bucket named `cloudrive`, run `rclone mkdir drive:gateway/cloudrive`. To expose an existing folder, serve its dedicated parent instead.
2. Generate a separate access key and secret for the gateway. Keep them in your service's secret store. The following example assumes two nonempty alphanumeric values supplied through environment variables. The embedded quotes in `RCLONE_AUTH_KEY` keep the pair together. A gateway without authentication allows anonymous access.

```sh
export RCLONE_AUTH_KEY="\"${GATEWAY_KEY:?},${GATEWAY_SECRET:?}\""
rclone serve s3 drive:gateway --addr 127.0.0.1:9000
```

3. Keep the gateway running. Use a different port and credentials per workspace or remote. This example uses the same network namespace as the API. In separate containers, use a private HTTPS endpoint reachable from the API. The browser's localhost is irrelevant.
4. In **Connect**, use a unique external account ID, endpoint `http://127.0.0.1:9000`, bucket `cloudrive`, region `us-east-1` and the gateway keys. Keep provider passwords out of Cloudrive.

[rclone serve s3](https://rclone.org/commands/rclone_serve_s3/) is experimental. Check access with a disposable file before using important data. Saving the connection records the configuration. Open the account and verify that listing, upload, download and deletion work. Storage usage reflects the accessible bucket and may omit the cloud account's quota.

## Use a synced folder

Set up sync independently and confirm the files are available locally. An exported copy is a snapshot. Without an external sync tool, changes only affect that copy.

- **SMB** requires a dedicated share reachable from the API on a trusted network. Enter the file server name, share, SMB username and password. Use an account restricted to the intended files.
- **Local** appears in the provider selector only when the API has a valid `LOCAL_STORAGE_ROOT` and the operator is a server superuser. Create the synced subfolder inside this root and enter its relative path. Symlinks are rejected. Local uploads are limited to 64 MiB.

Check sync direction and deletion behavior before connecting. Changes and deletions can propagate to the cloud. Cloudrive cannot verify that a separate sync client is running or that its files are current.
