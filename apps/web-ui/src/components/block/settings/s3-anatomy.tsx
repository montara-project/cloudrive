import { Button } from '@cloudrive/shared/ui'
import { IconCopy, IconKey } from '@tabler/icons-react'
import { toast } from 'sonner'

export function CopyButton({ text, label }: { text: string; label: string }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      toast.success(label + ' copied')
    } catch {
      toast.error('Could not copy. Select the text manually.')
    }
  }
  return (
    <Button
      type="button"
      variant="ghost"
      onClick={copy}
      className="h-8 shrink-0 rounded-lg bg-[#e9f4ff] px-3 text-[13px] font-extrabold text-[#0067bb] hover:bg-[#dceeff] hover:text-[#005da8] max-md:h-11 dark:bg-sky-950 dark:text-sky-200"
    >
      <IconCopy />
      Copy {label}
    </Button>
  )
}

export default function S3Anatomy({
  endpoint,
  region,
  bucket,
}: {
  endpoint: string
  region: string
  bucket?: string
}) {
  return (
    <div className="overflow-hidden rounded-[14px] border">
      <dl className="grid grid-cols-2 gap-y-5 p-4 @lg:p-6 @min-[960px]:grid-cols-[47.5%_27%_1fr] [&_dt]:mb-2 [&_dt]:text-sm [&_dt]:font-bold [&_dt]:text-muted-foreground">
        <div className="col-span-full @min-[960px]:col-span-1 @min-[960px]:pr-5">
          <dt>Endpoint URL</dt>
          <dd className="flex flex-wrap items-center gap-3">
            <code className="font-geist-mono text-lg font-semibold">{endpoint}</code>
            <CopyButton label="endpoint" text={endpoint} />
          </dd>
        </div>
        <div className="pr-3 @min-[960px]:border-l @min-[960px]:pl-7">
          <dt>Signing region</dt>
          <dd className="font-geist-mono text-base leading-8 font-semibold">{region}</dd>
        </div>
        <div className="border-l pl-4 @lg:pl-7">
          <dt>Addressing style</dt>
          <dd className="text-base leading-8">Path-style</dd>
        </div>
      </dl>
      <ExampleRequest endpoint={endpoint} bucket={bucket} />
      <ClientSetup endpoint={endpoint} region={region} bucket={bucket ?? 'your-bucket'} />
    </div>
  )
}

function ClientSetup({
  endpoint,
  region,
  bucket,
}: {
  endpoint: string
  region: string
  bucket: string
}) {
  const clients = [
    {
      name: 'aws-cli',
      text: `export AWS_ACCESS_KEY_ID=<access key ID>
export AWS_SECRET_ACCESS_KEY=<secret key>
export AWS_DEFAULT_REGION=${region}
export AWS_ENDPOINT_URL=${endpoint}
aws s3 sync ./folder s3://${bucket}/folder`,
    },
    {
      name: 'rclone',
      text: `# rclone.conf
[cloudrive]
type = s3
provider = Other
access_key_id = <access key ID>
secret_access_key = <secret key>
region = ${region}
endpoint = ${endpoint}
force_path_style = true

# Compare with the time of the upload
rclone sync --update --use-server-modtime ./folder cloudrive:${bucket}/folder`,
    },
  ]
  return (
    <div className="grid gap-4 border-t p-4 @lg:px-6 @min-[760px]:grid-cols-2">
      {clients.map(({ name, text }) => (
        <section key={name} className="min-w-0">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="font-extrabold">Sync with {name}</h3>
            <CopyButton label={name + ' setup'} text={text} />
          </div>
          <pre
            aria-label={name + ' setup'}
            className="rounded-[10px] bg-[#142943] whitespace-pre-wrap wrap-anywhere p-4 font-geist-mono text-[13px] leading-6 text-white"
          >
            {text}
          </pre>
        </section>
      ))}
    </div>
  )
}

export function ExampleRequest({
  endpoint,
  bucket,
  object,
}: {
  endpoint: string
  bucket?: string
  object?: string
}) {
  return (
    <div className="border-t bg-[#f6f9fc] px-4 pt-4 pb-5 @lg:px-6 dark:bg-muted/50">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-extrabold">
          Example request: {object ? 'read ' + object : 'list objects in a bucket'}
        </h3>
        <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
          <IconKey size={16} />
          Sign requests with AWS Signature Version 4
        </p>
      </div>
      <div className="flex items-start gap-3 rounded-[10px] bg-[#142943] p-4 font-geist-mono leading-7 text-white">
        <span className="shrink-0 whitespace-nowrap rounded-md bg-[#26475b] px-2 text-sm leading-7 font-semibold text-[#8aeed1]">
          GET
        </span>
        <code className="break-all">
          {endpoint.replace(/\/+$/, '')}/
          <span className="text-[#8bd2ff]">
            {bucket ? encodeURIComponent(bucket) : 'your-bucket'}
          </span>
          {object ? (
            '/' + encodeURIComponent(object)
          ) : (
            <span className="text-[#c9d9ee]">?list-type=2</span>
          )}
        </code>
      </div>
    </div>
  )
}
