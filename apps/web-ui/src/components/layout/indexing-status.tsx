import { Button, Popover, PopoverContent, PopoverTrigger, useSidebar } from '@cloudrive/shared/ui'
import { IconRefresh } from '@tabler/icons-react'
import { Link } from '@tanstack/react-router'
import { ArrowRight, CircleAlert, CirclePause, Clock, RefreshCw, TriangleAlert } from 'lucide-react'
import { createContext, useContext, useState } from 'react'

import { type SyncAccount, useSyncMonitor } from '@/hooks/use-sync-monitor'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'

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
  const search = { tab: 'sync', org, ws, account }
  const title = `Sync ${status} · ${name} · View sync activity`
  return (
    <Link
      to="/settings"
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

export function WorkspaceIndexing() {
  const { orgId, wsId } = useWorkspaceContext()
  return wsId ? <IndexingStatus key={wsId} org={orgId} ws={wsId} /> : null
}

function IndexingStatus({ org, ws }: { org: string; ws: string }) {
  const [open, setOpen] = useState(false)
  const query = useSyncMonitor(ws)
  const data = query.data
  const accounts = data?.accounts ?? []
  const count = (status: SyncAccount['status']) =>
    accounts.filter((a) => a.status === status).length
  const active = count('indexing') + count('queued')
  const paused = count('paused')
  const failed = count('failed')
  const warning = count('warning')
  const latest = accounts.reduce(
    (time, a) => Math.max(time, Date.parse(a.updated_at ?? '') || 0),
    0
  )
  const title = 'Indexing status'
  const summary = data ? `${data.indexed_accounts} of ${data.total_accounts} accounts indexed` : ''
  const badge = failed + warning || active || paused
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={title}
          title={summary || title}
        >
          <IconRefresh
            className={
              active
                ? 'size-4.5 text-primary motion-safe:animate-[spin_3s_linear_infinite]'
                : 'size-4.5'
            }
          />
          {!!badge && (
            <span
              aria-hidden
              className={`absolute top-0 right-0 rounded-full px-1 text-[10px] font-semibold tabular-nums ${failed ? 'bg-red-600 text-white' : warning ? 'bg-orange-700 text-white' : active ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground'}`}
            >
              {badge > 99 ? '99+' : badge}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        aria-label={title}
        align="end"
        collisionPadding={10}
        className="w-[min(21rem,calc(100vw-20px))] max-h-[var(--radix-popover-content-available-height)] overflow-y-auto rounded-xl text-sm wrap-anywhere"
      >
        <h2 className="font-semibold">{title}</h2>
        <p className="mt-1 text-muted-foreground" role="status">
          {summary || (query.isPending ? 'Checking status…' : 'Status unavailable.')}
        </p>
        {data && (
          <>
            {!!data.total_accounts && (
              <progress
                aria-label="Accounts indexed"
                className="mt-2 block h-1.5 w-full accent-primary"
                max={data.total_accounts}
                value={data.indexed_accounts}
              />
            )}
            <div className="my-3 flex flex-wrap justify-between gap-2 text-xs tabular-nums">
              <span>{active} active</span>
              <span className={failed ? 'text-red-600 dark:text-red-400' : ''}>
                {failed} failed
              </span>
              {!!warning && (
                <span className="text-orange-700 dark:text-orange-400">
                  {warning} warning{warning > 1 && 's'}
                </span>
              )}
              <span>{paused} paused</span>
            </div>
            <p className="text-xs text-muted-foreground">
              Last updated {latest ? clock.format(latest) : '—'}
            </p>
          </>
        )}
        {query.isError && (
          <Button variant="outline" size="sm" className="mt-2" onClick={() => void query.refetch()}>
            Refresh status
          </Button>
        )}
        <Link
          to="/settings"
          search={{ tab: 'sync', org, ws }}
          onClick={() => setOpen(false)}
          className="mt-3 flex items-center justify-between border-t pt-3 font-medium text-primary hover:underline"
        >
          View sync activity <ArrowRight className="size-4" />
        </Link>
      </PopoverContent>
    </Popover>
  )
}
