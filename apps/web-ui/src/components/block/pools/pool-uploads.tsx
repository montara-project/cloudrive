import { formatBytes } from '@cloudrive/shared/lib'
import { Button } from '@cloudrive/shared/ui'
import { IconChevronDown, IconChevronUp } from '@tabler/icons-react'
import { useState } from 'react'

import { useWorkspaceContext } from '@/hooks/use-workspace-context'

import { reasonLabel } from './pool-model'
import { canRetryJob, isPending, type PoolJob, type PoolQueue } from './pool-queue'
import { usePoolUploads } from './pool-upload-context'

function progress(job: PoolJob) {
  if (!job.file.size) return job.state === 'completed' ? 100 : 0
  return Math.floor((100 * (job.upload?.offset ?? 0)) / job.file.size)
}

function status(job: PoolJob) {
  const reason = job.reason
    ? reasonLabel(job.reason)
    : job.status === 403
      ? 'You no longer have permission to upload here.'
      : job.status === 404
        ? 'This pool or folder is no longer available.'
        : undefined
  switch (job.state) {
    case 'queued':
      return 'Waiting'
    case 'canceling':
      return 'Canceling…'
    case 'completed':
      return 'Saved and verified'
    case 'canceled':
      return 'Canceled'
    case 'interrupted':
      return `Paused at ${progress(job)}%. ${reason || 'The connection was interrupted.'}`
    case 'failed':
      return reason || 'Upload failed. Check your connection and try again.'
    case 'active':
      return !job.upload
        ? 'Choosing an account…'
        : progress(job) === 100
          ? 'Verifying in Google Drive…'
          : `${progress(job)}% sent`
  }
}

/** App-wide queue. It takes its own row under the page, so it never covers page controls. */
export function PoolUploads() {
  const { wsId } = useWorkspaceContext()
  const { jobs, queue } = usePoolUploads()
  const [collapsed, setCollapsed] = useState(false)
  if (!queue || !jobs.length) return null
  const open = jobs.filter((job) => isPending(job) || job.state === 'interrupted').length
  const failed = jobs.filter((job) => job.state === 'failed' || job.state === 'interrupted').length
  return (
    <section
      aria-label="Uploads"
      className="flex max-h-[35dvh] shrink-0 flex-col border-t bg-card px-4 py-2 text-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          size="sm"
          variant="ghost"
          aria-expanded={!collapsed}
          onClick={() => setCollapsed(!collapsed)}
        >
          Virtual Drive uploads · {open ? `${open} open` : 'finished'}
          {failed > 0 && <span className="text-destructive">({failed} need attention)</span>}
          {collapsed ? <IconChevronUp /> : <IconChevronDown />}
        </Button>
        {jobs.length > open && (
          <Button size="sm" variant="ghost" onClick={() => queue.clear(wsId)}>
            Clear finished
          </Button>
        )}
      </div>
      {!collapsed && (
        <div className="min-h-0 overflow-y-auto px-3">
          {open > 0 && (
            <p className="text-xs text-muted-foreground">
              You can use other pages. Closing this tab or signing out stops uploads.
            </p>
          )}
          <ul className="divide-y">
            {jobs.map((job) => (
              <Row key={job.id} job={job} queue={queue} />
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

function Row({ job, queue }: { job: PoolJob; queue: PoolQueue }) {
  const { upload, file } = job
  const problem = job.state === 'failed' || job.state === 'interrupted'
  return (
    <li
      data-pool-upload={file.name}
      data-state={job.state}
      className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3"
    >
      <div className="min-w-[min(12rem,100%)] flex-1 space-y-1 wrap-anywhere">
        <p className="font-medium">
          {file.name}{' '}
          <span className="font-normal text-muted-foreground">{formatBytes(file.size)}</span>
        </p>
        <p className="text-xs text-muted-foreground">
          {job.place}
          {upload && ` → ${upload.account_name || upload.account_email}`}
        </p>
        {isPending(job) && (
          <progress
            aria-label={file.name}
            max={100}
            value={progress(job)}
            className="h-1.5 w-full accent-primary"
          />
        )}
        <p role="status" className={problem ? 'text-xs text-destructive' : 'text-xs'}>
          {status(job)}
          {!!upload?.failovers &&
            ` · Moved to another account ${upload.failovers === 1 ? 'once' : `${upload.failovers} times`}`}
        </p>
      </div>
      {job.state === 'interrupted' && (
        <Button
          variant="outline"
          aria-label={`Resume ${file.name}`}
          onClick={() => void queue.resume(job.id)}
        >
          Resume
        </Button>
      )}
      {canRetryJob(job) && (
        <Button
          variant="outline"
          aria-label={`Retry ${file.name}`}
          onClick={() => void queue.resume(job.id)}
        >
          Retry
        </Button>
      )}
      {(isPending(job) || job.state === 'interrupted') && (
        <Button
          variant="outline"
          aria-label={`Cancel ${file.name}`}
          disabled={job.state === 'canceling'}
          onClick={() => queue.cancel(job.id)}
        >
          Cancel
        </Button>
      )}
    </li>
  )
}
