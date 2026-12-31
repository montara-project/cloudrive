import { formatBytes } from '@cloudrive/shared/lib'
import { Button } from '@cloudrive/shared/ui'
import { useState } from 'react'

import { useWorkspaceContext } from '@/hooks/use-workspace-context'

import { uploadAction, UploadRow, UploadToast } from '../drive/upload-toast'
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

/** App-wide queue, shown as an upload toast. */
export function PoolUploads() {
  const { wsId } = useWorkspaceContext()
  const { jobs, queue } = usePoolUploads()
  const [collapsed, setCollapsed] = useState(false)
  if (!queue || !jobs.length) return null
  const open = jobs.filter((job) => isPending(job) || job.state === 'interrupted').length
  const failed = jobs.filter((job) => job.state === 'failed' || job.state === 'interrupted').length
  return (
    <UploadToast
      title="Virtual Drive uploads"
      total={jobs.length}
      done={jobs.filter((job) => job.state === 'completed').length}
      issues={failed}
      hint={
        open > 0
          ? 'You can use other pages. Closing this tab or signing out stops uploads.'
          : undefined
      }
      finished={jobs.every((job) => job.state === 'completed')}
      collapsed={collapsed}
      onToggle={() => setCollapsed(!collapsed)}
      onClear={jobs.length > open ? () => queue.clear(wsId) : undefined}
      onClose={() => queue.clear(wsId)}
    >
      {jobs.map((job) => (
        <Row key={job.id} job={job} queue={queue} />
      ))}
    </UploadToast>
  )
}

function Row({ job, queue }: { job: PoolJob; queue: PoolQueue }) {
  const { upload, file } = job
  return (
    <UploadRow
      data-pool-upload={file.name}
      data-state={job.state}
      file={file}
      place={job.place + (upload ? ` → ${upload.account_name || upload.account_email}` : '')}
      status={
        `${formatBytes(file.size)} · ${status(job)}` +
        (upload?.failovers
          ? ` · Moved to another account ${upload.failovers === 1 ? 'once' : `${upload.failovers} times`}`
          : '')
      }
      tone={
        job.state === 'completed'
          ? 'done'
          : job.state === 'failed' || job.state === 'interrupted'
            ? 'error'
            : undefined
      }
      progress={isPending(job) ? progress(job) : undefined}
    >
      {job.state === 'interrupted' && (
        <Button
          variant="outline"
          className={uploadAction}
          aria-label={`Resume ${file.name}`}
          onClick={() => void queue.resume(job.id)}
        >
          Resume
        </Button>
      )}
      {canRetryJob(job) && (
        <Button
          variant="outline"
          className={uploadAction}
          aria-label={`Retry ${file.name}`}
          onClick={() => void queue.resume(job.id)}
        >
          Retry
        </Button>
      )}
      {(isPending(job) || job.state === 'interrupted') && (
        <Button
          variant="outline"
          className={uploadAction}
          aria-label={`Cancel ${file.name}`}
          disabled={job.state === 'canceling'}
          onClick={() => queue.cancel(job.id)}
        >
          Cancel
        </Button>
      )}
    </UploadRow>
  )
}
