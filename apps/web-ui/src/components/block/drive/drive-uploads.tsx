import { Button } from '@cloudrive/shared/ui'
import { IconUpload } from '@tabler/icons-react'
import { useMutation } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import { queries } from '@/lib/api/queries'

import { syncStars } from './starred-store'
import { type Destination, type Job, pending, UploadQueue } from './upload-queue'

function status(job: Job) {
  switch (job.state) {
    case 'accepted':
      return 'Accepted by provider'
    case 'oversize':
      return 'Too large · 64 MiB maximum'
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

export function DriveUploads({
  wsId,
  target,
  prefix,
}: {
  wsId: string
  target: Destination
  prefix: string
}) {
  const input = useRef<HTMLInputElement>(null)
  const [jobs, setJobs] = useState<Job[]>([])
  const [queue] = useState(() => new UploadQueue(setJobs))
  const execute = queries.drive.execute(wsId, syncStars)
  const { mutateAsync } = useMutation({
    ...execute,
    onSuccess: (...args) => {
      queue.afterBatch(args[1].account, async () => {
        await execute.onSuccess?.(...args)
      })
    },
    gcTime: 0,
    retry: false,
    networkMode: 'always',
  })
  const add = (files: FileList | null) => {
    if (files) void queue.add(Array.from(files), target, prefix, mutateAsync)
  }
  useEffect(() => {
    const cancel = () => queue.cancel()
    window.addEventListener('pagehide', cancel)
    return () => {
      window.removeEventListener('pagehide', cancel)
      cancel()
    }
  }, [queue])
  return (
    <>
      <input
        type="file"
        multiple
        ref={input}
        hidden
        onChange={(event) => {
          add(event.target.files)
          event.target.value = ''
        }}
      />
      <Button
        onClick={() => input.current?.click()}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault()
          add(event.dataTransfer.files)
        }}
      >
        <IconUpload /> Upload files
      </Button>
      {jobs.length > 0 && (
        <section
          aria-label="Upload queue"
          className="order-last max-h-64 w-full min-w-0 overflow-auto rounded-lg border p-3 text-sm"
        >
          <div className="flex items-center justify-between">
            <span>Uploads · Stay on this page until finished</span>
            {jobs.some((job) => !pending(job)) && (
              <Button size="sm" variant="ghost" onClick={() => queue.clear()}>
                Clear finished
              </Button>
            )}
          </div>
          {jobs.map((job, index) => (
            <div key={index} className="flex items-center gap-3 border-t py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate" title={job.key}>
                  {job.target.name} / {job.key}
                </p>
                <p role="status" className="text-xs text-muted-foreground">
                  {status(job)}
                </p>
                {job.state === 'sending' && (
                  <progress aria-label={job.file.name} max={job.file.size || 1} value={job.sent} />
                )}
              </div>
              {job.state === 'conflict' && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void queue.keepBoth(job.controller, mutateAsync)}
                >
                  Keep both
                </Button>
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
    </>
  )
}
