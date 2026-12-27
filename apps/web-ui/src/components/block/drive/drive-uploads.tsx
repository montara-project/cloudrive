import { formatBytes } from '@cloudrive/shared/lib'
import { Button } from '@cloudrive/shared/ui'
import { useMutation } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { queries } from '@/lib/api/queries'

import { DriveDestination, type DestinationProps, rememberDestination } from './drive-destination'
import { syncStars } from './starred-store'
import { type Job, pending, UploadQueue } from './upload-queue'

function status(job: Job) {
  switch (job.state) {
    case 'accepted':
      return 'Accepted by provider'
    case 'oversize':
      return job.reason ?? 'Too large · 64 MiB maximum'
    case 'skipped':
      return 'Skipped'
    case 'conflict':
      return 'Name already exists. Keep both to add a numbered copy.'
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

export function DriveUploads(props: DestinationProps) {
  const { wsId } = props
  const [jobs, setJobs] = useState<Job[]>([])
  const [queue] = useState(() => new UploadQueue(setJobs))
  const execute = queries.drive.execute(wsId, syncStars)
  const { mutateAsync } = useMutation({
    ...execute,
    onSuccess: (...args) => {
      const { account, key } = args[1]
      rememberDestination(wsId, account, key.slice(0, key.lastIndexOf('/') + 1))
      queue.afterBatch(account, async () => {
        await execute.onSuccess?.(...args)
      })
    },
    gcTime: 0,
    retry: false,
    networkMode: 'always',
  })
  useEffect(() => {
    const cancel = () => queue.cancel()
    window.addEventListener('pagehide', cancel)
    return () => {
      window.removeEventListener('pagehide', cancel)
      cancel()
    }
  }, [queue])
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <DriveDestination
        key={props.context}
        {...props}
        send={(files, target, prefix) => void queue.add(files, target, prefix, mutateAsync)}
      />
      {jobs.length > 0 && (
        <section
          aria-label="Upload queue"
          className="order-last max-h-64 w-full min-w-0 overflow-auto rounded-lg border p-3 text-sm"
        >
          <div className="flex items-center justify-between">
            <span>
              Uploads · {formatBytes(jobs.reduce((size, job) => size + job.file.size, 0))} · Stay on
              this page until finished
            </span>
            {jobs.some((job) => !pending(job)) && (
              <Button size="sm" variant="ghost" onClick={() => queue.clear()}>
                Clear finished
              </Button>
            )}
          </div>
          {jobs.map((job, index) => (
            <div key={index} className="flex flex-wrap items-center gap-3 border-t py-2">
              <div className="min-w-32 flex-1">
                <p className="break-all" title={job.key}>
                  {job.target.name} / {job.key}
                </p>
                <p role="status" className="text-xs text-muted-foreground">
                  {formatBytes(job.file.size)} · {status(job)}
                </p>
                {job.state === 'sending' && (
                  <progress aria-label={job.file.name} max={job.file.size || 1} value={job.sent} />
                )}
              </div>
              {(job.state === 'failed' || job.state === 'canceled') && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void queue.resume(job.controller, mutateAsync)}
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
                      onClick={() => void queue.resume(job.controller, mutateAsync, 'replace')}
                    >
                      Replace
                    </Button>
                  )}
                  <Button size="sm" variant="outline" onClick={() => queue.skip(job.controller)}>
                    Skip
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void queue.keepBoth(job.controller, mutateAsync)}
                  >
                    Keep Both
                  </Button>
                </>
              )}
              {pending(job) && (
                <Button size="sm" variant="outline" onClick={() => queue.cancel(job.controller)}>
                  Cancel
                </Button>
              )}
            </div>
          ))}
        </section>
      )}
    </div>
  )
}
