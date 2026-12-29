import { formatBytes } from '@cloudrive/shared/lib'
import { Button } from '@cloudrive/shared/ui'
import { IconChevronDown, IconChevronUp, IconCloudUpload } from '@tabler/icons-react'
import { useMutation } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'

import { AccountIdentity } from '@/components/layout/account-identity'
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

export function DriveUploads(props: DestinationProps & { queueHost?: HTMLDivElement | null }) {
  const { wsId } = props
  const [jobs, setJobs] = useState<Job[]>([])
  const [queue] = useState(() => new UploadQueue(setJobs))
  const [collapsedAt, collapse] = useState<number>()
  const complete =
    jobs.length > 0 && jobs.every((j) => j.state === 'accepted' || j.state === 'skipped')
  const issues = jobs.filter(
    (j) => !pending(j) && j.state !== 'accepted' && j.state !== 'skipped'
  ).length
  useEffect(() => {
    if (!complete) return
    const timer = setTimeout(() => collapse(0), 3000)
    return () => clearTimeout(timer)
  }, [complete])
  const collapsed = collapsedAt === issues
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
  const panel = (
    <section
      aria-label="Upload queue"
      className={
        (props.context ? '' : 'fixed right-3 bottom-3 z-30 ') +
        'w-96 max-w-[calc(100vw-1.5rem)] max-h-[70dvh] overflow-auto rounded-xl border bg-popover text-sm text-popover-foreground shadow-lg'
      }
    >
      <div className="flex flex-wrap items-center gap-1 px-2 py-1">
        <Button
          variant="ghost"
          size="sm"
          className="h-auto min-w-0 flex-1 flex-wrap justify-start whitespace-normal wrap-anywhere"
          aria-expanded={!collapsed}
          onClick={() => collapse(collapsed ? undefined : issues)}
        >
          <IconCloudUpload className="text-primary" /> {complete ? 'Uploads finished' : 'Uploads'} ·{' '}
          {jobs.length}{' '}
          {issues > 0 && <span className="text-destructive">({issues} unresolved)</span>}
          {collapsed ? <IconChevronUp /> : <IconChevronDown />}
        </Button>
        {jobs.some((j) => !pending(j)) && (
          <Button size="sm" variant="ghost" onClick={() => queue.clear()}>
            Clear finished
          </Button>
        )}
      </div>
      <div hidden={collapsed} className="max-h-[22dvh] overflow-auto px-3">
        {jobs.some(pending) && (
          <p className="pb-2 text-xs text-muted-foreground">Stay on this page until finished</p>
        )}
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
      </div>
    </section>
  )
  return (
    <div
      className={
        props.context
          ? 'flex items-center gap-3 max-sm:gap-1 max-sm:[&_button]:size-11 max-sm:[&_button]:p-0'
          : 'flex min-w-0 flex-wrap items-center gap-2'
      }
    >
      <DriveDestination
        key={props.context}
        {...props}
        variant={props.variant}
        send={(files, target, prefix) => {
          collapse(undefined)
          void queue.add(files, target, prefix, mutateAsync)
        }}
      />
      {jobs.length > 0 && (props.queueHost ? createPortal(panel, props.queueHost) : panel)}
    </div>
  )
}
