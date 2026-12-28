import { formatBytes } from '@cloudrive/shared/lib'
import { Button } from '@cloudrive/shared/ui'
import { IconChevronDown, IconChevronUp, IconCloudUpload } from '@tabler/icons-react'
import { useEffect, useState } from 'react'

import { AccountIdentity } from '@/components/layout/account-identity'

import { type Job, pending, type Send, type UploadQueue } from './upload-queue'

function status(job: Job, keepBoth: boolean) {
  switch (job.state) {
    case 'accepted':
      return 'Accepted by provider'
    case 'oversize':
      return job.reason ?? 'Too large · 64 MiB maximum'
    case 'skipped':
      return 'Skipped'
    case 'conflict':
      return keepBoth
        ? 'Name already exists. Keep both to add a numbered copy.'
        : 'Name already exists. Replace it, or skip this file.'
    case 'failed':
      return job.reason
    case 'canceled':
      return job.sent ? 'Canceled · check provider for completion' : 'Canceled'
    case 'queued':
      return 'Queued'
    case 'sending':
      return job.sent === job.file.size
        ? 'Sent · awaiting provider'
        : `${Math.floor((100 * job.sent) / job.file.size)}% sent`
  }
}

export function UploadPanel({
  jobs,
  queue,
  send,
  className,
  label = 'Upload queue',
  title = 'Uploads',
  hint = 'Stay on this page until finished',
  keepBoth = true,
}: {
  jobs: Job[]
  queue: UploadQueue
  send: Send
  className: string
  label?: string
  title?: string
  hint?: string
  /** Whether the destination can store a numbered copy next to a taken name. */
  keepBoth?: boolean
}) {
  const [collapsedAt, collapse] = useState<string>()
  const complete =
    jobs.length > 0 && jobs.every((j) => j.state === 'accepted' || j.state === 'skipped')
  const issues = jobs.filter(
    (j) => !pending(j) && j.state !== 'accepted' && j.state !== 'skipped'
  ).length
  // New files or new problems open the list again.
  const token = `${jobs.length}:${issues}`
  useEffect(() => {
    if (!complete) return
    const timer = setTimeout(() => collapse(token), 3000)
    return () => clearTimeout(timer)
  }, [complete, token])
  const collapsed = collapsedAt === token
  return (
    <section aria-label={label} className={className}>
      <div className="flex flex-wrap items-center gap-1 px-2 py-1">
        <Button
          variant="ghost"
          size="sm"
          className="h-auto min-w-0 flex-1 flex-wrap justify-start whitespace-normal wrap-anywhere"
          aria-expanded={!collapsed}
          onClick={() => collapse(collapsed ? undefined : token)}
        >
          <IconCloudUpload className="text-primary" /> {complete ? `${title} finished` : title} ·{' '}
          {jobs.length}{' '}
          {issues > 0 && <span className="text-destructive">({issues} unresolved)</span>}
          {collapsed ? <IconChevronUp /> : <IconChevronDown />}
        </Button>
        {jobs.some((j) => !pending(j)) && (
          <Button size="sm" variant="ghost" onClick={() => queue.clear(jobs[0].target.workspace)}>
            Clear finished
          </Button>
        )}
      </div>
      <div hidden={collapsed} className="max-h-[22dvh] overflow-auto px-3">
        {jobs.some(pending) && <p className="pb-2 text-xs text-muted-foreground">{hint}</p>}
        {jobs.map((job, index) => (
          <div key={index} className="flex flex-wrap items-center gap-3 border-t py-2">
            <div className="min-w-[min(8rem,100%)] flex-1">
              <p className="break-all" title={job.key}>
                <AccountIdentity
                  wrap
                  name={job.target.name}
                  slug={job.target.slug}
                  brand={job.target.brand}
                  provider={job.target.provider}
                />
                / {job.key}
              </p>
              <p role="status" className="break-words text-xs text-muted-foreground">
                {formatBytes(job.file.size)} · {status(job, keepBoth)}
              </p>
              {job.state === 'sending' && (
                <progress aria-label={job.file.name} max={job.file.size || 1} value={job.sent} />
              )}
            </div>
            {(job.state === 'failed' || job.state === 'canceled') && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => void queue.resume(job.controller, send)}
              >
                Retry
              </Button>
            )}
            {job.state === 'conflict' && (
              <>
                {job.canReplace && (
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => void queue.resume(job.controller, send, 'replace')}
                  >
                    Replace
                  </Button>
                )}
                <Button size="sm" variant="outline" onClick={() => queue.skip(job.controller)}>
                  Skip
                </Button>
                {keepBoth && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void queue.keepBoth(job.controller, send)}
                  >
                    Keep Both
                  </Button>
                )}
              </>
            )}
            {pending(job) && (
              <Button size="sm" variant="outline" onClick={() => queue.cancel(job.controller)}>
                Cancel
              </Button>
            )}
          </div>
        ))}
      </div>
    </section>
  )
}
