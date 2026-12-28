import { SimpleAlertDialog } from '@cloudrive/shared/block'
import { formatBytes, toastAxiosError } from '@cloudrive/shared/lib'
import { Badge, Button, Progress } from '@cloudrive/shared/ui'
import { IconArrowRight, IconChevronDown, IconChevronUp } from '@tabler/icons-react'
import { useState } from 'react'

import type { TransferItemFilter, TransferJob } from '@/lib/api/dtos/transfer-center'

import { useTransferMutations } from '@/lib/api/queries/transfer-center'

import { ItemList } from './item-list'
import { count, progress, reasonLabel, speedOptions, speedValue, states } from './model'
import { Choice } from './parts'
import { UndoDialog, UndoStatus } from './undo'

const filters: { value: TransferItemFilter; label: string }[] = [
  { value: 'all', label: 'All files' },
  { value: 'done', label: 'Done' },
  { value: 'failed', label: 'Failed' },
  { value: 'skipped', label: 'Skipped' },
  { value: 'conflicts', label: 'Conflicts' },
  { value: 'unsupported', label: 'Not supported' },
]
const undoFilters: typeof filters = [
  { value: 'undo_available', label: 'Can be restored' },
  { value: 'restored', label: 'Restored' },
  { value: 'undo_failed', label: 'Not restored' },
]
const controls = [
  ['pause', 'Pause'],
  ['resume', 'Resume'],
  ['retry', 'Retry failed'],
] as const

export function JobCard({
  wsId,
  job,
  review,
}: {
  wsId: string
  job: TransferJob
  review: () => void
}) {
  const { control, bandwidth } = useTransferMutations(wsId)
  const [open, setOpen] = useState(false)
  const [canceling, setCanceling] = useState(false)
  const [undoing, setUndoing] = useState(false)
  const [filter, setFilter] = useState<TransferItemFilter>('all')
  const percent = progress(job)
  const running = job.status === 'running'
  const pending = ['queued', 'running', 'paused'].includes(job.status)
  const name = `${job.operation === 'move' ? 'Move' : 'Copy'} ${count(job.files_total, 'file')}`
  const facts = [
    `${job.files_done.toLocaleString()} of ${count(job.files_total, 'file')}`,
    `${formatBytes(job.bytes_done)} of ${formatBytes(job.bytes_total)}`,
    running && job.bytes_per_second > 0 && `${formatBytes(job.bytes_per_second)}/s`,
    job.failed > 0 && `${job.failed} failed`,
    job.skipped > 0 && `${job.skipped} skipped`,
    job.unsupported > 0 && `${job.unsupported} not supported`,
  ].filter(Boolean)
  const problem = job.message || reasonLabel(job.reason)
  return (
    <li data-job={job.id} data-status={job.status} className="rounded-xl border bg-card text-sm">
      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1 basis-48 space-y-1 wrap-anywhere">
            <p className="font-medium">
              {name}
              {job.origin === 'balance' && (
                <span className="font-normal text-muted-foreground"> · Rebalance</span>
              )}
            </p>
            <p className="flex flex-wrap items-center gap-x-1 text-muted-foreground">
              {job.source.name}
              <IconArrowRight aria-label="to" className="size-4 shrink-0" />
              {job.destination.name} /{job.destination.key}
            </p>
          </div>
          <Badge appearance="light" variant={states[job.status].variant}>
            {states[job.status].label}
          </Badge>
        </div>
        {percent !== null && job.status !== 'review' && (
          <Progress aria-label={`${name} progress`} value={percent} />
        )}
        <p className="text-xs text-muted-foreground">
          {job.status === 'scanning' || job.status === 'review'
            ? `${count(job.files_total, 'file')} · ${formatBytes(job.bytes_total)}`
            : facts.join(' · ')}
        </p>
        {running && job.current && (
          <p className="truncate text-xs" title={job.current}>
            {job.current}
          </p>
        )}
        {problem && (
          <p
            className={
              job.status === 'failed'
                ? 'text-xs text-destructive wrap-anywhere'
                : 'text-xs wrap-anywhere'
            }
          >
            {problem}
            {job.retry_at &&
              pending &&
              ` Next try at ${new Date(job.retry_at).toLocaleTimeString()}.`}
          </p>
        )}
        <UndoStatus wsId={wsId} job={job} />
        <div className="flex flex-wrap items-center gap-2">
          {job.status === 'review' && (
            <Button size="sm" variant="primary" onClick={review}>
              Review
            </Button>
          )}
          {controls.map(
            ([action, label]) =>
              job.actions.includes(action) && (
                <Button
                  key={action}
                  size="sm"
                  variant="outline"
                  disabled={control.isPending}
                  onClick={() =>
                    control.mutate({ id: job.id, action }, { onError: toastAxiosError })
                  }
                >
                  {label}
                </Button>
              )
          )}
          {job.actions.includes('cancel') && (
            <Button
              size="sm"
              variant="outline"
              disabled={control.isPending}
              onClick={() => setCanceling(true)}
            >
              Cancel
            </Button>
          )}
          {job.actions.includes('undo') && (
            <Button size="sm" variant="outline" onClick={() => setUndoing(true)}>
              Restore originals
            </Button>
          )}
          {pending && (
            <Choice
              label="Speed limit"
              value={job.bandwidth_bps === null ? 'none' : String(job.bandwidth_bps)}
              options={speedOptions(job.bandwidth_bps)}
              disabled={bandwidth.isPending}
              onChange={(value) =>
                bandwidth.mutate(
                  { id: job.id, bps: speedValue(value) },
                  { onError: toastAxiosError }
                )
              }
            />
          )}
          <Button
            size="sm"
            variant="ghost"
            aria-expanded={open}
            className="ms-auto"
            onClick={() => setOpen(!open)}
          >
            Files {open ? <IconChevronUp /> : <IconChevronDown />}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Created {new Date(job.created_at).toLocaleString()}
          {job.finished_at && ` · Finished ${new Date(job.finished_at).toLocaleString()}`}
        </p>
      </div>
      {open && (
        <div className="border-t">
          <div className="p-3">
            <Choice
              label="Show files"
              value={filter}
              options={job.undo || job.undo_available ? [...filters, ...undoFilters] : filters}
              onChange={(value) => setFilter(value as TransferItemFilter)}
            />
          </div>
          <div className="max-h-80 overflow-y-auto">
            <ItemList wsId={wsId} job={job} filter={filter} empty="No files in this list." />
          </div>
        </div>
      )}
      {undoing && <UndoDialog wsId={wsId} jobId={job.id} close={() => setUndoing(false)} />}
      <SimpleAlertDialog
        open={canceling}
        onOpenChange={setCanceling}
        title="Cancel this transfer?"
        description={
          job.operation === 'move'
            ? 'Files that already moved stay at the destination. The rest stay where they are.'
            : 'Files that were already copied stay at the destination.'
        }
        cancelText="Keep going"
        confirmText="Cancel transfer"
        onConfirm={() =>
          control.mutate({ id: job.id, action: 'cancel' }, { onError: toastAxiosError })
        }
      />
    </li>
  )
}
