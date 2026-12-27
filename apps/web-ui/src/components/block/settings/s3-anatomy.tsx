import { Button } from '@cloudrive/shared/ui'
import { IconCopy } from '@tabler/icons-react'
import { toast } from 'sonner'

export default function S3Anatomy({
  endpoint,
  region,
  bucket,
}: {
  endpoint: string
  region: string
  bucket?: string
}) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(endpoint)
      toast.success('Endpoint copied')
    } catch {
      toast.error('Could not copy — select the text manually')
    }
  }

  return (
    <section className="bg-fine-grid-board flex flex-col gap-4 rounded-2xl border border-border p-3 sm:p-6">
      <dl className="flex flex-wrap items-end gap-6">
        <div className="min-w-0">
          <dt className="text-sm text-muted-foreground">Path-style endpoint</dt>
          <dd className="font-mono break-all">{endpoint}</dd>
        </div>
        <div>
          <dt className="text-sm text-muted-foreground">Signing region</dt>
          <dd className="font-mono break-all">{region}</dd>
        </div>
        <Button size="sm" variant="outline" onClick={copy}>
          <IconCopy className="size-4" /> Copy endpoint
        </Button>
      </dl>
      {bucket && (
        <p className="border-t pt-4 text-sm">
          Example list request (requires signing)
          <code className="mt-1 block break-all">
            GET {endpoint}/{encodeURIComponent(bucket)}?list-type=2
          </code>
        </p>
      )}
    </section>
  )
}
