import { SimpleAlertDialog } from '@cloudrive/shared/block'
import { cn, formatBytes, toastAxiosError } from '@cloudrive/shared/lib'
import {
  Button,
  Sheet,
  SheetContent,
  SheetTitle,
  SheetDescription,
  Progress,
} from '@cloudrive/shared/ui'
import {
  IconArrowBackUp,
  IconArrowRight,
  IconChevronRight,
  IconFolderSymlink,
  IconCopy,
  IconGauge,
  IconListCheck,
  IconPlayerPause,
  IconPlayerPlay,
  IconRefresh,
  IconX,
} from '@tabler/icons-react'
import { Fragment, useState } from 'react'

import type { TransferItemFilter, TransferJob } from '@/lib/api/dtos/transfer-center'

import { useTransferMutations } from '@/lib/api/queries/transfer-center'

import { ProviderLogo as AccountIcon } from '../manager-account'
import { ItemList } from './item-list'
import {
  amounts,
  progress,
  reasonLabel,
  shortTime,
  speedOptions,
  speedValue,
  states,
  summary,
} from './model'
import { Choice, IconAction } from './parts'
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
  ['pause', 'Pause', IconPlayerPause],
  ['resume', 'Resume', IconPlayerPlay],
  ['retry', 'Retry failed', IconRefresh],
] as const

/** Shared with the header row, so the columns line up. Narrow screens stack them. */
export const columns =
  'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-4 @4xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1.4fr)_4.5rem_8rem_4rem_11rem] @4xl:pointer-coarse:grid-cols-[minmax(0,1.2fr)_minmax(0,1.4fr)_4.5rem_8rem_4rem_12rem]'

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
  const running = job.status === 'running'
  const pending = ['queued', 'running', 'paused'].includes(job.status)
  // A finished job says how far it got in words. Only one that can still advance needs a bar.
  const percent = pending ? progress(job) : null
  const name = summary(job)
  const left = [
    job.failed > 0 && `${job.failed.toLocaleString()} failed`,
    job.skipped > 0 && `${job.skipped.toLocaleString()} skipped`,
    job.unsupported > 0 && `${job.unsupported.toLocaleString()} not supported`,
  ].filter(Boolean)
  const target = [job.destination.name, job.destination.key].filter(Boolean).join(' / ')
  const problem = [
    job.message || reasonLabel(job.reason),
    job.retry_at && pending && `Next try at ${new Date(job.retry_at).toLocaleTimeString()}.`,
  ]
    .filter(Boolean)
    .join(' ')
  const times = [
    ...(job.finished_at ? [['Finished', job.finished_at]] : []),
    ['Created', job.created_at],
    ...(job.started_at ? [['Started', job.started_at]] : []),
  ]
  const state = states[job.status]
  const dot = {
    success: 'bg-emerald-500',
    destructive: 'bg-red-500',
    warning: 'bg-amber-500',
    secondary: 'bg-slate-400',
    info: 'bg-blue-500',
  }[state.variant]
  const MoveIcon = job.operation === 'move' ? IconFolderSymlink : IconCopy
  const at = new Date(job.started_at || job.created_at)
  const buttons = (
    <>
      {job.status === 'review' && (
        <IconAction
          label="Review"
          size="sm"
          className="px-2 font-bold text-primary max-sm:h-11 pointer-coarse:h-11"
          name={name}
          onClick={() => {
            setOpen(false)
            review()
          }}
        >
          <IconListCheck />
          Review
        </IconAction>
      )}
      {controls.map(
        ([action, label, Icon]) =>
          job.actions.includes(action) && (
            <IconAction
              key={action}
              size="sm"
              className="px-2 font-bold text-primary max-sm:h-11 pointer-coarse:h-11"
              label={label}
              name={name}
              disabled={control.isPending}
              onClick={() => control.mutate({ id: job.id, action }, { onError: toastAxiosError })}
            >
              <Icon />
              {label}
            </IconAction>
          )
      )}
      {job.actions.includes('cancel') && (
        <IconAction
          label="Cancel"
          name={name}
          disabled={control.isPending}
          onClick={() => {
            setOpen(false)
            setCanceling(true)
          }}
        >
          <IconX />
        </IconAction>
      )}
      {job.actions.includes('undo') && (
        <IconAction
          label="Restore originals"
          name={name}
          onClick={() => {
            setOpen(false)
            setUndoing(true)
          }}
        >
          <IconArrowBackUp />
        </IconAction>
      )}
    </>
  )
  return (
    <li data-job={job.id} data-status={job.status}>
      {running ? (
        <div className="space-y-3 rounded-2xl border p-5">
          <div className="flex flex-wrap items-center gap-3">
            <span className="grid size-11 place-items-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950 dark:text-blue-400">
              <MoveIcon />
            </span>
            <div className="min-w-0 flex-1 basis-48">
              <h3 className="text-lg font-extrabold wrap-anywhere">
                {name.replace(/^Copy /, 'Copying ').replace(/^Move /, 'Moving ')} to{' '}
                {job.destination.name}
              </h3>
              <p className="text-muted-foreground wrap-anywhere">
                {job.source.name} → {target}
              </p>
            </div>
            <div className="flex items-center gap-2">{buttons}</div>
          </div>
          <div className="flex flex-wrap justify-between gap-2">
            <strong className="truncate">{job.current}</strong>
            <span>
              {formatBytes(job.bytes_done)} of {formatBytes(job.bytes_total)}{' '}
              <strong className="text-primary">{percent !== null && percent + '%'}</strong>
            </span>
          </div>
          {percent !== null && (
            <Progress value={percent} aria-label={name + ' progress'} className="h-2" />
          )}
          <div className="flex flex-wrap items-center justify-between text-muted-foreground">
            {job.files_done} of {job.files_total} files complete
            <Button
              variant="ghost"
              className="h-7 font-bold text-primary"
              onClick={() => setOpen(true)}
            >
              View details <IconChevronRight />
            </Button>
          </div>
        </div>
      ) : (
        <div
          className={cn(
            columns,
            'group relative min-h-[64px] py-1 hover:bg-blue-50 focus-within:bg-blue-50 dark:hover:bg-muted dark:focus-within:bg-muted @max-4xl:gap-y-1'
          )}
        >
          <button
            type="button"
            className="absolute inset-0 cursor-pointer rounded-sm focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={`Files and details, ${name}`}
            aria-haspopup="dialog"
            title={job.item_name || name}
            aria-expanded={open}
            onClick={() => setOpen(true)}
          />
          <div className="flex min-w-0 items-center gap-2 font-bold text-sm" title={name}>
            <span
              className={cn(
                'grid size-7 shrink-0 place-items-center rounded-lg',
                job.operation === 'move'
                  ? 'bg-violet-500/10 text-violet-600 dark:text-violet-300'
                  : 'bg-sky-500/10 text-sky-700 dark:text-sky-300'
              )}
            >
              <MoveIcon className="size-4" aria-label={job.operation} />
            </span>
            <span className="min-w-0 truncate">
              {job.item_name || name}
              <span className="block text-xs font-normal text-muted-foreground">
                {job.operation === 'move' ? 'Move' : 'Copy'}
              </span>
            </span>
          </div>
          <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto_auto_minmax(0,1fr)] items-center gap-1.5 text-[13px] text-muted-foreground @max-4xl:col-span-full @max-4xl:row-start-2">
            {[job.source, job.destination].map((party, i) => (
              <Fragment key={i}>
                {i === 1 && <IconArrowRight className="size-3.5 shrink-0" />}
                <AccountIcon slug={party.provider} />
                <span className="truncate font-semibold">
                  {party.name.replace(/^Google Drive — /, '')}
                </span>
              </Fragment>
            ))}
          </div>
          <span className="text-[13px] tabular-nums @max-4xl:hidden">
            {job.files_total ? formatBytes(job.bytes_total) : '—'}
          </span>
          <div className="text-xs @max-4xl:justify-self-end @max-4xl:col-start-2 @max-4xl:row-start-1">
            <span
              className={cn(
                'flex w-fit items-center gap-1.5 rounded-lg px-2 py-1 font-bold',
                state.variant === 'success'
                  ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200'
                  : state.variant === 'warning' && job.status !== 'completed_with_errors'
                    ? 'bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200'
                    : state.variant === 'destructive' || job.status === 'completed_with_errors'
                      ? 'bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300'
                      : 'bg-muted'
              )}
            >
              <span className={cn('size-1.5 shrink-0 rounded-full', dot)} />
              {running && percent !== null
                ? `${Math.round(percent)}%`
                : job.status === 'completed_with_errors'
                  ? 'With errors'
                  : state.label}
            </span>
            {percent !== null && (
              <Progress className="mt-1 h-1" aria-label={`${name} progress`} value={percent} />
            )}
          </div>
          <div className="text-[13px] text-muted-foreground tabular-nums @max-4xl:col-start-1 @max-4xl:row-start-3 @max-4xl:flex @max-4xl:flex-wrap @max-4xl:gap-x-3">
            <span className="@4xl:hidden">
              {job.files_total ? formatBytes(job.bytes_total) : '—'}
            </span>
            {times.map(([label, value], i) => (
              <time
                key={label}
                dateTime={value}
                className={i === times.length - 1 ? '' : 'sr-only'}
                title={shortTime(value)}
              >
                <span className="sr-only">{label} </span>
                {i !== times.length - 1
                  ? shortTime(value)
                  : at.toDateString() === new Date().toDateString()
                    ? at.toLocaleTimeString(undefined, {
                        hour: '2-digit',
                        minute: '2-digit',
                        hour12: false,
                      })
                    : at.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
              </time>
            ))}
          </div>
          <div className="relative flex flex-wrap items-center justify-end @max-4xl:col-start-2 @max-4xl:row-start-3">
            <div className="flex flex-wrap items-center justify-end gap-1 group-hover:opacity-100 group-focus-within:opacity-100">
              {buttons}
            </div>
            <IconAction
              label="Open details"
              size="sm"
              className="px-2 font-bold max-sm:h-11 pointer-coarse:h-11"
              aria-haspopup="dialog"
              name={name}
              onClick={() => setOpen(true)}
            >
              {!job.actions.length && job.status !== 'review' && (
                <span className="text-primary">Details</span>
              )}
              <IconChevronRight />
            </IconAction>
          </div>
          {job.undo && (
            <div className="col-span-full relative">
              <UndoStatus wsId={wsId} job={job} />
            </div>
          )}
        </div>
      )}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent className="gap-0 font-nunito text-sm text-[#14243c] [--primary:#0078d4] [--muted-foreground:#465f7c] data-[side=right]:w-full data-[side=right]:sm:max-w-lg dark:text-foreground dark:[--muted-foreground:#d1dbea] dark:[--primary:#9addff]">
          <div className="flex min-h-[68px] flex-col justify-center border-b px-5 py-3 pe-12">
            <SheetTitle className="text-lg font-extrabold wrap-anywhere">
              {job.item_name || name}
            </SheetTitle>
            <SheetDescription>
              {job.item_name && name + ' · '}
              {state.label}
              {job.origin === 'balance' && ' · Rebalance'}
            </SheetDescription>
          </div>
          <div className="scrollbar-seamless min-h-0 flex-1 overflow-y-auto">
            <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-4">
              <div className="text-sm tabular-nums">
                {amounts(job).join(' · ')}
                <p className="text-xs text-muted-foreground">{left.join(' · ')}</p>
              </div>
              <div className="flex gap-1">{buttons}</div>
            </div>
            <div className="px-2 pb-4">
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 px-3 pt-3 text-xs wrap-anywhere">
                {[
                  ['From', job.source.name],
                  ['To', target],
                  ...times.map(([label, at]) => [label, new Date(at).toLocaleString()]),
                  ...(problem ? [['Note', problem]] : []),
                ].map(([label, value]) => (
                  <Fragment key={label}>
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd>{value}</dd>
                  </Fragment>
                ))}
              </dl>
            </div>
            <div className="px-5">
              {pending && (
                <div className="col-span-full flex basis-full flex-wrap items-center gap-2">
                  <div className="min-w-0 flex-1 basis-48 space-y-1">
                    {percent !== null && (
                      <Progress aria-label={`${name} progress`} value={percent} />
                    )}
                    {running && (job.current || job.bytes_per_second > 0) && (
                      <p className="truncate text-xs text-muted-foreground" title={job.current}>
                        {[
                          job.bytes_per_second > 0 && `${formatBytes(job.bytes_per_second)}/s`,
                          job.current,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    )}
                  </div>

                  <Choice
                    label="Speed limit"
                    icon={<IconGauge className="size-4 shrink-0" />}
                    className="w-auto pointer-coarse:h-11"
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
                </div>
              )}
            </div>
            <div className="flex items-center justify-between mt-3 border-y bg-muted/50 px-5 py-2">
              <span className="font-medium">Files</span>
              <Choice
                label="Show files"
                value={filter}
                options={job.undo || job.undo_available ? [...filters, ...undoFilters] : filters}
                onChange={(value) => setFilter(value as TransferItemFilter)}
              />
            </div>
            <div className="px-2">
              <ItemList
                key={filter}
                wsId={wsId}
                job={job}
                filter={filter}
                empty="No files in this list."
              />
            </div>
          </div>
        </SheetContent>
      </Sheet>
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
