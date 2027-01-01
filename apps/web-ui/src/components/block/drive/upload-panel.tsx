import { formatBytes } from '@cloudrive/shared/lib'
import { Button } from '@cloudrive/shared/ui'
import { useState } from 'react'

import { AccountIdentity } from '@/components/layout/account-identity'

import { type Job, pending, type Send, type UploadQueue } from './upload-queue'
import { uploadAction, UploadRow, UploadToast } from './upload-toast'

function status(job: Job, keepBoth: boolean) {
  switch (job.state) {
    case 'accepted':
      return 'Accepted by provider'
    case 'oversize':
      return (
        job.reason ??
        (job.target.maxUpload ? 'Too large · 10,000 MiB maximum' : 'Too large · 64 MiB maximum')
      )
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
        : `${Math.floor((100 * job.sent) / job.file.size)}% sent${job.pace ? ' · ' + job.pace : ''}`
  }
}

export function UploadPanel({
  jobs,
  queue,
  send,
  title = 'Uploads',
  hint = 'Stay on this page until finished',
  keepBoth = true,
}: {
  jobs: Job[]
  queue: UploadQueue
  send: Send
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
  const collapsed = collapsedAt === token
  const clear = () => queue.clear(jobs[0].target.workspace)
  return (
    <UploadToast
      title={title}
      total={jobs.length}
      done={jobs.filter((j) => j.state === 'accepted' || j.state === 'skipped').length}
      issues={issues}
      hint={jobs.some(pending) ? hint : undefined}
      finished={complete}
      collapsed={collapsed}
      onToggle={() => collapse(collapsed ? undefined : token)}
      onClear={jobs.some((j) => !pending(j)) ? clear : undefined}
      onClose={clear}
    >
      {jobs.map((job) => {
        const slash = job.key.lastIndexOf('/')
        return (
          <UploadRow
            key={job.id}
            file={job.file}
            name={job.key.slice(slash + 1)}
            place={
              <>
                <AccountIdentity
                  wrap
                  name={job.target.name}
                  slug={job.target.slug}
                  brand={job.target.brand}
                  provider={job.target.provider}
                />
                {slash > 0 && ` / ${job.key.slice(0, slash).replaceAll('/', ' / ')}`}
              </>
            }
            status={`${formatBytes(job.file.size)} · ${status(job, keepBoth)}`}
            tone={
              job.state === 'accepted'
                ? 'done'
                : job.state === 'conflict'
                  ? 'warning'
                  : job.state === 'failed' || job.state === 'oversize'
                    ? 'error'
                    : undefined
            }
            progress={job.state === 'sending' ? (100 * job.sent) / (job.file.size || 1) : undefined}
          >
            {(job.state === 'failed' || job.state === 'canceled') && (
              <Button
                variant="outline"
                className={uploadAction}
                onClick={() => void queue.resume(job.controller, send)}
              >
                Retry
              </Button>
            )}
            {job.state === 'conflict' && (
              <>
                {job.canReplace && (
                  <Button
                    variant="destructive"
                    className={uploadAction}
                    onClick={() => void queue.resume(job.controller, send, 'replace')}
                  >
                    Replace
                  </Button>
                )}
                <Button
                  variant="outline"
                  className={uploadAction}
                  onClick={() => queue.skip(job.controller)}
                >
                  Skip
                </Button>
                {keepBoth && (
                  <Button
                    variant="outline"
                    className={uploadAction}
                    onClick={() => void queue.keepBoth(job.controller, send)}
                  >
                    Keep Both
                  </Button>
                )}
              </>
            )}
            {pending(job) && (
              <Button
                variant="outline"
                className={uploadAction}
                onClick={() => queue.cancel(job.controller)}
              >
                Cancel
              </Button>
            )}
          </UploadRow>
        )
      })}
    </UploadToast>
  )
}
