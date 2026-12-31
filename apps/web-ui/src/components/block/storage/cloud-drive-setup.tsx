import { ExternalLink } from 'lucide-react'

import type { CloudDrive } from './cloud-drives'

export function CloudDriveSetup({ drive, local }: { drive: CloudDrive; local: boolean }) {
  return (
    <section className="space-y-2 rounded-xl border bg-muted/40 p-4 text-sm leading-5 wrap-anywhere">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong className="font-extrabold">{drive.method}</strong>
        <a
          href={drive.website}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-primary hover:underline"
        >
          Open {drive.name} <ExternalLink className="size-3.5" aria-hidden />
        </a>
      </div>
      <p>{drive.note}</p>
      {drive.remote ? (
        <details>
          <summary className="cursor-pointer font-bold text-primary">
            Set up rclone on the API host
          </summary>
          <ol className="mt-2 list-decimal space-y-2 pl-5">
            <li>
              Run <code>rclone config</code> and create a{' '}
              <a
                className="text-primary underline"
                href={'https://rclone.org/' + drive.remote + '/'}
                target="_blank"
                rel="noreferrer"
              >
                {drive.remote} remote
              </a>{' '}
              named <code>drive</code>. Sign in through rclone.
            </li>
            <li>
              Create a dedicated folder <code>drive:gateway/cloudrive</code>. Configure a private
              access key and secret using{' '}
              <a
                className="text-primary underline"
                href="https://rclone.org/commands/rclone_serve_s3/"
                target="_blank"
                rel="noreferrer"
              >
                RCLONE_AUTH_KEY
              </a>
              . Set its value to <code>{'"ACCESS_KEY,SECRET_KEY"'}</code> with both quotes,
              replacing the placeholders. Without authentication the gateway allows anonymous
              access.
            </li>
            <li>
              Keep the experimental gateway running on the API host with{' '}
              <code>rclone serve s3 drive:gateway --addr 127.0.0.1:9000</code>.
            </li>
            <li>
              Use <code>http://127.0.0.1:9000</code> only on the same host, bucket{' '}
              <code>cloudrive</code> and region <code>us-east-1</code>. For a separate host, use
              HTTPS.
            </li>
          </ol>
        </details>
      ) : local ? (
        <p>
          Choose a dedicated synced subfolder under LOCAL_STORAGE_ROOT on the API host. Deletions
          can propagate to the cloud.
        </p>
      ) : (
        <p>
          Share a dedicated folder over SMB on a trusted network. Use the file server’s credentials.
          Cloudrive can read, change and delete files in this share.
        </p>
      )}
      <p className="font-bold">Never enter your {drive.name} password here.</p>
      {!local && <p>Saving does not test access. Open the account and check a test file.</p>}
    </section>
  )
}
