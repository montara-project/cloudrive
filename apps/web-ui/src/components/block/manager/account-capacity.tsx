import { formatBytes } from '@cloudrive/shared/lib'
import {
  Button,
  LoadingRows,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from '@cloudrive/shared/ui'
import {
  IconAlertTriangle,
  IconBan,
  IconBuilding,
  IconChevronLeft,
  IconChevronRight,
  IconCircleCheck,
  IconHelpCircle,
  IconKey,
  IconTrendingUp,
  IconX,
} from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import type { CapacityAccount } from '@/lib/api/dtos/manager-capacity'

import { capacityQueries } from '@/lib/api/queries/manager-capacity'

import LimitsDialog from './limits-dialog'
import { accountLabel, ProviderLogo } from './manager-account'
import {
  capacityStatus,
  driveFiles,
  type driveActions,
  failures,
  forecastText,
  levels,
  quotaNote,
  reserveNote,
  uploadBlock,
} from './overview-model'
import { day, Failure, when } from './parts'
import TrendChart from './trend-chart'

export function Status({ label }: { label: string }) {
  const danger = ['Almost full', 'Uploads blocked', 'Reconnect', 'Check failed'].includes(label)
  const Icon =
    label === 'Healthy'
      ? IconCircleCheck
      : label === 'Reconnect'
        ? IconKey
        : label === 'Uploads blocked'
          ? IconBan
          : danger || label === 'Filling up'
            ? IconAlertTriangle
            : label === 'Org storage'
              ? IconBuilding
              : IconHelpCircle
  const tone = danger
    ? 'bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300'
    : label === 'Healthy'
      ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200'
      : label === 'Filling up'
        ? 'bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200'
        : 'bg-muted text-muted-foreground'
  return (
    <span
      className={
        'inline-flex w-fit items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold ' + tone
      }
    >
      <Icon size={15} />
      {label}
    </span>
  )
}

export default function AccountCapacity({
  wsId,
  account: a,
  all,
  close,
  previous,
  next,
  cleanup,
  actions,
  move,
}: {
  wsId: string
  account: CapacityAccount
  all: CapacityAccount[]
  close: () => void
  previous?: () => void
  next?: () => void
  cleanup: () => void
  actions: ReturnType<typeof driveActions>
  move: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [days, setDays] = useState(30)
  const query = useQuery(capacityQueries.history(wsId, a.account_id, days))
  const name = accountLabel(a)
  const email = a.email && a.email !== name ? a.email : undefined
  const block = uploadBlock(a)
  const notes = [reserveNote(a), quotaNote(a, all), failures[a.failure]].filter(Boolean)
  const parts: [string, number | null, string][] = [
    [
      a.drive_bytes === null ? 'Used space' : 'Files in Drive',
      driveFiles(a) ?? a.used_bytes,
      'bg-[#107ed5]',
    ],
    ['Trash', a.drive_bytes === null ? null : a.trash_bytes, 'bg-amber-500'],
    ['Gmail and Photos', a.other_bytes, 'bg-violet-500'],
    ['Free space', a.free_bytes, 'bg-[#d6e2ef] dark:bg-slate-600'],
  ]
  const organization = a.quota_kind === 'organization'
  const primary = 'h-11 rounded-full bg-[#0078d4] px-3 text-white hover:bg-[#0069bf]'
  const outline = 'h-11 rounded-xl border-border px-3 shadow-none'
  const forecast = organization || a.total_bytes === null ? undefined : query.data?.forecast
  return (
    <Sheet
      open
      onOpenChange={(v) => {
        if (!v) close()
      }}
    >
      <SheetContent
        showCloseButton={false}
        className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-lg font-nunito text-sm text-[#14243c] [--primary:#0078d4] [--muted-foreground:#465f7c] dark:text-foreground dark:[--muted-foreground:#d1dbea] dark:[--primary:#9addff]"
      >
        <header className="flex min-h-[68px] items-center border-b px-4 sm:pl-7">
          <SheetTitle className="mr-auto text-lg font-extrabold">Storage trend</SheetTitle>
          <Button
            variant="ghost"
            size="icon"
            disabled={!previous}
            onClick={previous}
            aria-label="Previous account"
          >
            <IconChevronLeft />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            disabled={!next}
            onClick={next}
            aria-label="Next account"
          >
            <IconChevronRight />
          </Button>
          <span className="mx-2 h-6 border-l" />
          <Button variant="ghost" size="icon" onClick={close} aria-label="Close trend">
            <IconX />
          </Button>
        </header>
        <div
          className="scrollbar-seamless min-h-0 flex-1 space-y-6 overflow-y-auto p-4 sm:p-7"
          key={a.account_id}
        >
          <div className="flex flex-wrap items-center gap-3">
            <span className="grid size-12 place-items-center rounded-xl border">
              <ProviderLogo slug={a.provider} />
            </span>
            <div className="min-w-[110px] flex-1">
              <h3 className="truncate text-xl font-extrabold" title={name}>
                {name}
              </h3>
              <SheetDescription className="truncate" title={email}>
                {email ?? when(a.measured_at)}
              </SheetDescription>
            </div>
            <Status label={block ? levels[a.level].label : capacityStatus(a)} />
          </div>
          {block && (
            <div className="space-y-1 rounded-xl bg-orange-50 p-4 text-amber-900 dark:bg-amber-950 dark:text-amber-100">
              <strong className="flex items-center gap-2">
                <IconBan size={18} />
                Uploads blocked
              </strong>
              <p>
                {a.free_bytes !== null && a.free_bytes <= a.reserve_bytes && a.reserve_bytes > 0
                  ? 'This account has ' +
                    formatBytes(a.free_bytes) +
                    ' free and a ' +
                    formatBytes(a.reserve_bytes) +
                    ' reserve. To resume uploads, free up more than ' +
                    formatBytes(a.reserve_bytes + (a.pending_bytes || 0) - a.free_bytes) +
                    ' or reduce the reserve.'
                  : block}
              </p>
            </div>
          )}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <strong className="text-2xl font-extrabold">
                {a.used_bytes === null
                  ? 'Not measured yet'
                  : formatBytes(a.used_bytes) + (a.partial ? ' or more' : '')}
              </strong>
              {a.used_bytes !== null && (
                <span className="text-muted-foreground">
                  {a.total_bytes !== null ? 'of ' + formatBytes(a.total_bytes) : ''} used
                </span>
              )}
              {a.used_percent !== null && (
                <strong className="ml-auto text-base">{Math.round(a.used_percent)}%</strong>
              )}
            </div>
            {!!a.total_bytes && (
              <div className="flex h-3 overflow-hidden rounded-full bg-muted" aria-hidden>
                {parts.map(
                  ([label, value, color]) =>
                    value !== null && (
                      <div
                        key={label}
                        className={color}
                        style={{ width: (value / (a.total_bytes ?? 1)) * 100 + '%' }}
                      />
                    )
                )}
              </div>
            )}
            <dl className="space-y-2 text-muted-foreground">
              {parts.map(
                ([label, value, color]) =>
                  value !== null && (
                    <div key={label} className="flex items-center gap-2">
                      <span className={'size-2.5 rounded-full ' + color} />
                      <dt>{label}</dt>
                      <dd className="ml-auto font-bold text-foreground">{formatBytes(value)}</dd>
                    </div>
                  )
              )}
            </dl>
            {!!a.pending_bytes && <p>Uploads in progress · {formatBytes(a.pending_bytes)}</p>}
            {notes.map((note) => (
              <p key={note} className="wrap-anywhere text-muted-foreground">
                {note}
              </p>
            ))}
          </section>
          <section className="space-y-3 border-t pt-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-lg font-extrabold">Usage history</h3>
              <div role="group" aria-label="Time range" className="flex rounded-xl bg-muted p-1">
                {[7, 30, 90].map((value) => (
                  <button
                    key={value}
                    className="rounded-lg px-2.5 py-1 text-[13px] text-muted-foreground aria-pressed:bg-background aria-pressed:font-extrabold aria-pressed:text-primary"
                    aria-pressed={value === days}
                    onClick={() => setDays(value)}
                  >
                    {value} days
                  </button>
                ))}
              </div>
            </div>
            {organization && (
              <p className="text-muted-foreground">
                This chart shows pooled storage use across the organization.
              </p>
            )}
            {query.isPending ? (
              <LoadingRows label="Loading history…" count={3} />
            ) : query.isError ? (
              <Failure error={query.error} retry={() => void query.refetch()} />
            ) : (
              <TrendChart key={days} account={a} samples={query.data.samples} name={name} />
            )}
          </section>
          {forecast && forecast.state !== 'no_limit' && (
            <section className="space-y-2 rounded-xl bg-[#f1f7fe] p-4 dark:bg-blue-950">
              <strong className="flex items-center gap-2">
                <IconTrendingUp size={18} className="text-primary" />
                {forecast.full_at
                  ? 'Projected to fill up by ' + day(forecast.full_at)
                  : 'Storage forecast'}
              </strong>
              <p className="text-muted-foreground">
                {forecast.full_at
                  ? 'Usage grew by ' + formatBytes(forecast.bytes_per_day) + ' per day on average.'
                  : forecastText(forecast, day)}{' '}
                {forecast.full_at &&
                  forecast.reserve_at &&
                  !block &&
                  'Uploads stop at the reserve around ' + day(forecast.reserve_at) + '. '}{' '}
                {!!a.over_target_bytes &&
                  'Free up ' +
                    formatBytes(a.over_target_bytes) +
                    ' to get back to your ' +
                    a.target_percent +
                    '% target.'}
              </p>
            </section>
          )}
        </div>
        <footer className="grid grid-cols-[1fr_auto_auto] items-center gap-2 border-t p-4 sm:px-7">
          <Button
            variant="outline"
            className={outline + ' justify-self-start'}
            onClick={() => setEditing(true)}
          >
            Edit limits
          </Button>
          <Button
            variant={actions.primary ? 'outline' : 'primary'}
            className={actions.primary ? outline : primary}
            disabled={actions.empty}
            aria-describedby={actions.empty ? 'move-reason' : undefined}
            onClick={cleanup}
          >
            Clean up
          </Button>
          <Button
            variant={actions.primary ? 'primary' : 'outline'}
            className={actions.primary ? primary : outline}
            disabled={!!actions.reason}
            aria-describedby={actions.reason ? 'move-reason' : undefined}
            onClick={move}
          >
            Move files
          </Button>
          {actions.reason && (
            <p id="move-reason" className="col-span-3 text-right text-xs text-muted-foreground">
              {actions.reason}
            </p>
          )}
        </footer>
        {editing && (
          <LimitsDialog
            all={all}
            key={a.account_id}
            wsId={wsId}
            account={a}
            close={() => setEditing(false)}
          />
        )}
      </SheetContent>
    </Sheet>
  )
}
