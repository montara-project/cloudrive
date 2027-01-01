import { CopyButton } from './s3-anatomy'

/** WebDAV runs next to the S3 API and uses the same access keys and buckets. */
export default function S3WebDav({ endpoint }: { endpoint: string }) {
  const url = endpoint.replace(/\/+$/, '') + '/v1/webdav/'
  return (
    <section>
      <h2 className="mb-4 text-xl font-extrabold">WebDAV</h2>
      <div className="space-y-4 rounded-[14px] border p-4 @lg:p-6">
        <div>
          <h3 className="mb-2 text-sm font-bold text-muted-foreground">Server URL</h3>
          <div className="flex flex-wrap items-center gap-3">
            <code className="font-geist-mono text-lg font-semibold">{url}</code>
            <CopyButton label="WebDAV URL" text={url} />
          </div>
        </div>
        <ol className="list-decimal space-y-1 pl-5">
          <li>Map an account or pool to a bucket. Each bucket shows up as a folder.</li>
          <li>Add the server URL in a WebDAV client, such as rclone or Cyberduck.</li>
          <li>Sign in with an access key ID as user name and its secret key as password.</li>
        </ol>
        <p className="text-sm text-muted-foreground">
          Clients can browse, download, upload, create folders and delete files. Deleting folders,
          renaming and moving are not available. macOS Finder connects as read-only.
          {!url.startsWith('https:') &&
            ' This address is not encrypted, so use it only on a trusted network.'}
        </p>
      </div>
    </section>
  )
}
