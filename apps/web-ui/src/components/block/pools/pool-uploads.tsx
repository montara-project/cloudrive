import { formatBytes } from '@cloudrive/shared/lib'
import { Button } from '@cloudrive/shared/ui'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { poolKey } from '@/lib/api/queries/pools'
import { poolUploadApi } from '@/lib/api/services/pools'

import { reasonLabel } from './pool-model'
import { canRetryJob, isPending, type PoolJob, PoolQueue } from './pool-queue'

export function usePoolUploads(wsId: string) {
  const client = useQueryClient()
  const [jobs, setJobs] = useState<PoolJob[]>([])
  const [queue] = useState(
    () =>
      new PoolQueue(
        (poolId) => poolUploadApi(wsId, poolId),
        setJobs,
        (poolId) => void client.invalidateQueries({ queryKey: poolKey(wsId, poolId) })
      )
  )
  const busy = jobs.some((job) => isPending(job) || job.state === 'interrupted')
  useEffect(() => {
    if (!busy) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [busy])
  useEffect(() => () => queue.cancel(), [queue])
  return { jobs, queue }
}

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

export function PoolUploads({ jobs, queue }: { jobs: PoolJob[]; queue: PoolQueue }) {
  if (!jobs.length) return null
  const open = jobs.some((job) => isPending(job) || job.state === 'interrupted')
  return (
    <section aria-label="Uploads" className="rounded-2xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Uploads</h2>
        {jobs.some((job) => !isPending(job) && job.state !== 'interrupted') && (
          <Button size="sm" variant="ghost" onClick={() => queue.clear()}>
            Clear finished
          </Button>
        )}
      </div>
      {open && (
        <p className="text-xs text-muted-foreground">
          Stay on Storage Pools until uploads finish. Leaving cancels them.
        </p>
      )}
      <ul className="mt-2 max-h-80 divide-y overflow-y-auto">
        {jobs.map((job) => (
          <Row key={job.id} job={job} queue={queue} />
        ))}
      </ul>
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
