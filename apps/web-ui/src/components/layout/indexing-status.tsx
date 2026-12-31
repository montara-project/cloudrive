import { Button, Progress, useSidebar } from '@cloudrive/shared/ui'
import { Link } from '@tanstack/react-router'
import {
  Activity,
  ArrowRight,
  CircleAlert,
  CirclePause,
  CircleX,
  Clock,
  RefreshCw,
  TriangleAlert,
} from 'lucide-react'
import { createContext, useContext, useRef } from 'react'

import type { SyncAccount, useSyncMonitor } from '@/hooks/use-sync-monitor'

import type { indexingSummary } from './indexing-summary'

export const SyncStatuses = createContext(new Map<string, SyncAccount['status']>())
const clock = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const icons = {
  queued: [Clock, 'text-muted-foreground'],
  indexing: [RefreshCw, 'text-primary motion-safe:animate-[spin_3s_linear_infinite]'],
  paused: [CirclePause, 'text-muted-foreground'],
  warning: [TriangleAlert, 'text-orange-700 dark:text-orange-400'],
  failed: [CircleAlert, 'text-red-600 dark:text-red-400'],
} as const

export function AccountSync({
  org,
  ws,
  account,
  name,
}: {
  org: string
  ws: string
  account: string
  name: string
}) {
  const status = useContext(SyncStatuses).get(account)
  const { setOpenMobile } = useSidebar()
  if (!status || status === 'indexed' || !Object.hasOwn(icons, status)) return null
  const [Icon, color] = icons[status]
  const search = { org, ws, account }
  const title = `Sync ${status} · ${name} · View sync activity`
  return (
    <Link
      to="/settings/sync"
      search={search}
      onClick={() => setOpenMobile(false)}
      className="grid size-7 shrink-0 place-items-center rounded hover:bg-primary/10 max-md:size-[44px]"
      title={title}
      aria-label={title}
    >
      <Icon className={`size-4 ${color}`} />
    </Link>
  )
}

function revealStatus(panel: HTMLElement | null) {
  panel?.scrollIntoView({ block: 'nearest' })
}

export function WorkspaceIndexing({
  id,
  org,
  ws,
  sync,
  summary,
  onNavigate,
}: {
  id: string
  org: string
  ws: string
  sync: ReturnType<typeof useSyncMonitor>
  summary: ReturnType<typeof indexingSummary>
  onNavigate: () => void
}) {
  const { data, isError, isFetching, refetch } = sync
  const { active, paused, failed, warnings, latest, percent } = summary
  const content = useRef<HTMLDivElement>(null)
  return (
    <section
      id={id}
      ref={revealStatus}
      aria-label="Indexing status"
      className="dashboard-menu flex min-h-[214px] max-h-[277px] flex-col overflow-hidden border bg-popover leading-[1.4] wrap-anywhere [--inset:19px] max-[400px]:[--inset:12px]"
    >
      <div className="flex min-h-[57px] shrink-0 flex-wrap items-center justify-between gap-2 border-b px-(--inset) py-2">
        <h2 className="text-[18px] font-black max-[400px]:text-base">Indexing status</h2>
        {warnings > 0 && (
          <span className="flex items-center gap-1.5 rounded-[7px] bg-[#FFF1DB] px-[9px] py-1 text-[13px] font-extrabold text-[#954503] dark:bg-amber-950 dark:text-amber-300">
            <TriangleAlert className="size-[15px]" aria-hidden="true" />
            {warnings} {warnings === 1 ? 'warning' : 'warnings'}
          </span>
        )}
      </div>
      <div
        ref={content}
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Allow keyboard scrolling even without a retry button.
        tabIndex={0}
        role="region"
        aria-label="Indexing progress"
        className="min-h-0 grow overflow-y-auto overscroll-contain focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        {data && percent !== null ? (
          <div className="flex flex-col gap-[11px] px-(--inset) pt-4 pb-[17px] tabular-nums">
            <div
              className="flex items-center justify-between gap-2 text-[15px] font-extrabold"
              role="status"
            >
              <span>
                {data.indexed_accounts} of {data.total_accounts} accounts indexed
              </span>
              <span className="text-primary">{percent}%</span>
            </div>
            <Progress
              aria-label="Accounts indexed"
              aria-valuenow={percent}
              value={percent}
              className="h-2 bg-[#E4EDF7] dark:bg-muted"
              indicatorClassName="rounded-full bg-[#0078D4] dark:bg-primary"
            />
            <div className="flex flex-wrap justify-between gap-2 text-[13px] font-bold text-muted-foreground [&>span]:flex [&>span]:items-center [&>span]:gap-1.5 [&_svg]:size-[15px]">
              <span>
                <Activity aria-hidden="true" />
                {active} active
              </span>
              <span>
                <CirclePause aria-hidden="true" />
                {paused} paused
              </span>
              <span className={failed ? 'text-red-700 dark:text-red-300' : undefined}>
                <CircleX aria-hidden="true" />
                {failed} failed
              </span>
            </div>
          </div>
        ) : (
          <p
            role="status"
            className="px-(--inset) py-4 text-sm font-semibold text-muted-foreground"
          >
            {data ? 'No accounts to index.' : isError ? 'Status unavailable.' : 'Checking status…'}
          </p>
        )}
        {(data || isError) && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-[#F6F9FD] px-(--inset) py-3 dark:bg-muted/50">
            <div className="flex min-w-0 flex-col gap-[3px]" role="status">
              {isError && data && (
                <span className="text-[13.5px] font-extrabold">Couldn’t update status</span>
              )}
              {data && (
                <span className="text-[12.5px] font-semibold text-muted-foreground">
                  {latest ? `Last updated ${clock.format(latest)}` : 'No updates yet'}
                </span>
              )}
            </div>
            {isError && (
              <Button
                variant="outline"
                size="sm"
                className="h-[34px] gap-1.5 rounded-[9px] border-[#CFDDEA] bg-popover px-[11px] text-[13px] font-extrabold text-primary shadow-none max-md:h-11 pointer-coarse:h-11 dark:border-border"
                disabled={isFetching}
                onClick={() => {
                  content.current?.focus({ preventScroll: true })
                  void refetch()
                }}
              >
                <RefreshCw
                  className="size-[15px] opacity-100! motion-safe:aria-busy:animate-spin"
                  aria-busy={isFetching}
                />
                {isFetching ? 'Refreshing…' : 'Refresh status'}
              </Button>
            )}
          </div>
        )}
      </div>
      <Link
        to="/settings/sync"
        search={{ org, ws }}
        onClick={onNavigate}
        className="flex min-h-[51px] shrink-0 items-center gap-[9px] border-t px-(--inset) text-[14.5px] font-extrabold text-primary hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <Activity className="size-[17px]" aria-hidden="true" />
        View sync activity <ArrowRight className="ml-auto size-4" aria-hidden="true" />
      </Link>
    </section>
  )
}
