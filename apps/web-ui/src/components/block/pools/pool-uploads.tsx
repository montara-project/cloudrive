import { formatBytes } from '@cloudrive/shared/lib'
import { Button, Progress } from '@cloudrive/shared/ui'
import { useEffect, useState } from 'react'

import { useWorkspaceContext } from '@/hooks/use-workspace-context'

import { uploadAction, UploadRow, UploadToast } from '../drive/upload-toast'
import { reasonLabel } from './pool-model'
import { canRetryJob, isPending, type PoolJob, type PoolQueue } from './pool-queue'
import { paceLabel } from './pool-rate'
import { PoolRecovery } from './pool-recovery'
import { compactJobs, isIssue, summarize } from './pool-summary'
import { usePoolUploads } from './pool-upload-context'
import { PoolUploadControls } from './pool-upload-controls'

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

/** App-wide queue and the uploads a reload interrupted, each shown as an upload toast. */
export function PoolUploads() {
  return (
    <>
      <PoolRecovery />
      <QueueToast />
    </>
  )
}

function QueueToast() {
  const { wsId } = useWorkspaceContext()
  const { jobs, queue, settings } = usePoolUploads()
  const [collapsed, setCollapsed] = useState(false)
  const [showAll, setShowAll] = useState(false)
  if (!queue || !jobs.length) return null
  const open = jobs.filter((job) => isPending(job) || job.state === 'interrupted').length
  const compact = compactJobs(jobs)
  return (
    <UploadToast
      title="Virtual Drive uploads"
      total={jobs.length}
      done={jobs.filter((job) => job.state === 'completed').length}
      issues={jobs.filter(isIssue).length}
      hint={
        open > 0
          ? 'You can use other pages. Closing this tab or signing out stops uploads.'
          : undefined
      }
      summary={
        <>
          {jobs.length > 1 ? (
            <Summary jobs={jobs} queue={queue} wsId={wsId} />
          ) : (
            sending(jobs) && (
              <div className="border-t px-4 py-2">
                <Pace jobs={jobs} queue={queue} wsId={wsId} />
              </div>
            )
          )}
          {settings && sending(jobs) && <PoolUploadControls settings={settings} />}
        </>
      }
      finished={jobs.every((job) => job.state === 'completed')}
      collapsed={collapsed}
      onToggle={() => setCollapsed(!collapsed)}
      onClear={jobs.length > open ? () => queue.clear(wsId) : undefined}
      onClose={() => queue.clear(wsId)}
    >
      {compact.length < jobs.length && (
        <li className="px-4 py-1">
          <Button
            variant="ghost"
            className="h-8 rounded-[10px] px-2 text-[13px] font-extrabold text-primary max-md:h-11"
            onClick={() => setShowAll(!showAll)}
          >
            {showAll ? 'Show compact' : `Show all ${jobs.length} files`}
          </Button>
        </li>
      )}
      {(showAll ? jobs : compact).map((job) => (
        <Row key={job.id} job={job} queue={queue} />
      ))}
    </UploadToast>
  )
}

type QueueProps = { jobs: PoolJob[]; queue: PoolQueue; wsId: string }
const sending = (jobs: PoolJob[]) =>
  jobs.some((job) => job.state === 'queued' || job.state === 'active')

/** Speed and time left. Ticks on its own, because a stalled upload sends no updates. */
function Pace({ jobs, queue, wsId }: QueueProps) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const { rate, held } = queue.pace(wsId, now)
  return (
    <p className="text-[13px] font-bold text-foreground tabular-nums">
      {paceLabel(rate, summarize(jobs).left, held)}
    </p>
  )
}

function Summary({ jobs, queue, wsId }: QueueProps) {
  const { sent, total, percent, active, waiting, failed, done } = summarize(jobs)
  const retryable = jobs.some(
    (job) => job.state === 'interrupted' || (job.state === 'failed' && canRetryJob(job))
  )
  const cancelable = jobs.some(
    (job) => job.state === 'queued' || job.state === 'active' || job.state === 'interrupted'
  )
  return (
    <div className="border-t px-4 py-2 text-[13px] text-muted-foreground tabular-nums">
      <p>
        {formatBytes(sent)} of {formatBytes(total)} · {percent}%
      </p>
      {sending(jobs) && <Pace jobs={jobs} queue={queue} wsId={wsId} />}
      <Progress
        aria-label="Overall upload progress"
        value={percent}
        indicatorClassName="bg-[#3294e7]"
        className="my-1.5"
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p>
          {active} active · {waiting} waiting · {failed} failed · {done} done
        </p>
        <div className="flex flex-wrap gap-2">
          {retryable && (
            <Button
              variant="outline"
              className={uploadAction}
              onClick={() => void queue.retryFailed(wsId)}
            >
              Retry failed
            </Button>
          )}
          {cancelable && (
            <Button
              variant="outline"
              className={uploadAction}
              onClick={() => queue.cancelAll(wsId)}
            >
              Cancel all
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}

function Row({ job, queue }: { job: PoolJob; queue: PoolQueue }) {
  const { upload, file } = job
  const account = upload?.account_name || upload?.account_email
  return (
    <UploadRow
      data-pool-upload={file.name}
      data-state={job.state}
      file={file}
      place={job.place + (account ? ` → ${account}` : '')}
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
