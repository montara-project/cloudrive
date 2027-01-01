import { cn } from '@cloudrive/shared/lib'
import { Button, Popover, PopoverContent, PopoverTrigger } from '@cloudrive/shared/ui'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { formatDistanceToNowStrict, isYesterday } from 'date-fns'
import {
  Activity,
  Bell,
  CheckCheck,
  ChevronRight,
  CircleAlert,
  HardDrive,
  KeyRound,
  RefreshCw,
  Settings,
  X,
} from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'

import { usePoolAccess } from '@/hooks/use-pool-access'
import { useSession } from '@/hooks/use-session'
import { useSyncMonitor } from '@/hooks/use-sync-monitor'
import { capacityQueries } from '@/lib/api/queries/manager-capacity'
import { transferQueries } from '@/lib/api/queries/transfer-center'

import { WorkspaceIndexing } from './indexing-status'
import { indexingSummary } from './indexing-summary'
import { liveNoticeIds, readNoticeIds, workspaceNotices } from './notifications'
import { useAccountLinks } from './use-account-links'

const amber = 'bg-[#FFF0D8] text-[#B35B09] dark:bg-amber-950 dark:text-amber-300'
const icons = {
  login: [KeyRound, amber],
  capacity: [HardDrive, amber],
  error: [CircleAlert, 'bg-[#FFE9EB] text-[#C73946] dark:bg-red-950 dark:text-red-300'],
  sync: [RefreshCw, 'bg-[#EFEAFF] text-[#6950BF] dark:bg-purple-950 dark:text-purple-300'],
  transfer: [CheckCheck, 'bg-[#E0F6EE] text-[#008367] dark:bg-emerald-950 dark:text-emerald-300'],
} as const

function storeIds(key: string, ids: string[]) {
  try {
    localStorage.setItem(key, JSON.stringify(ids))
  } catch {
    // Keep the current session usable if the browser blocks storage.
  }
}

function received(at: string) {
  const date = new Date(at)
  if (!Number.isFinite(date.valueOf())) return null
  const label = isYesterday(date)
    ? 'Yesterday'
    : formatDistanceToNowStrict(date, { addSuffix: true })
        .replace(/minutes?/, 'min')
        .replace(/hours?/, 'hr')
  return (
    <time dateTime={at} title={date.toLocaleString()}>
      {label}
    </time>
  )
}

export default function NotificationsMenu() {
  const access = usePoolAccess()
  const storageKey = `cloudrive.notifications.read.${access.userId}.${access.wsId}`
  return <Inbox key={storageKey} storageKey={storageKey} {...access} />
}

function Inbox({
  storageKey,
  wsId,
  orgId,
  allowed,
}: ReturnType<typeof usePoolAccess> & { storageKey: string }) {
  const [open, setOpen] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const statusId = useId()
  const statusButton = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [read, setRead] = useState(() => readNoticeIds(storageKey))
  // shortcut: dismissals live in this browser like read marks, store them on the server to share them between devices.
  const dismissedKey = storageKey.replace('.read.', '.dismissed.')
  const [dismissed, setDismissed] = useState(() => readNoticeIds(dismissedKey))
  const { data: session } = useSession()
  const accounts = useAccountLinks(wsId)
  const sync = useSyncMonitor(wsId)
  const summary = indexingSummary(sync.data)
  const { active, failed, warnings, paused } = summary
  const jobs = useQuery({
    ...transferQueries.jobs(wsId, '', ''),
    enabled: allowed && open,
    refetchInterval: false,
  })
  const alerts = useQuery({
    ...capacityQueries.alerts(wsId, accounts.links.map((a) => a.id + a.status).join()),
    enabled: allowed && !accounts.loading,
  })
  const current = allowed && !alerts.isPlaceholderData ? alerts.data : undefined
  const [pruned, setPruned] = useState(current)
  if (current && current !== pruned) {
    setPruned(current)
    setRead(liveNoticeIds(read, current))
    setDismissed(liveNoticeIds(dismissed, current))
  }
  useEffect(() => {
    if (!current) return
    for (const key of [storageKey, dismissedKey])
      storeIds(key, liveNoticeIds(readNoticeIds(key), current))
  }, [current, storageKey, dismissedKey])
  const hidden = new Set(dismissed)
  const notices = workspaceNotices(
    accounts.failed ? [] : accounts.links,
    sync.data?.accounts ?? [],
    allowed && jobs.isSuccess ? jobs.data.jobs : [],
    session?.user.notification_prefs?.storage_alert !== false,
    allowed ? alerts.data : undefined
  ).filter((item) => !hidden.has(item.id))
  const seen = new Set(read)
  const unread = notices.filter((item) => !seen.has(item.id)).length
  function markRead(ids: string[]) {
    // Bound old IDs without losing any currently visible read state.
    const next = [...new Set([...ids, ...readNoticeIds(storageKey), ...read])].slice(
      0,
      Math.max(notices.length, 500)
    )
    setRead(next)
    storeIds(storageKey, next)
  }

  function dismiss(id: string) {
    const next = [...new Set([id, ...readNoticeIds(dismissedKey), ...dismissed])].slice(0, 500)
    setDismissed(next)
    storeIds(dismissedKey, next)
    // The focused button is about to disappear.
    list.current?.focus()
  }

  function close() {
    setExpanded(false)
    setOpen(false)
  }

  return (
    <Popover open={open} onOpenChange={(next) => (next ? setOpen(true) : close())}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Notifications"
          aria-description={`${unread} unread`}
          className="relative size-9! rounded-[10px]! text-[#415774] data-[state=open]:bg-[#E3F0FF] data-[state=open]:ring-1 data-[state=open]:ring-[#BDDAFA] max-md:size-11! pointer-coarse:size-11! dark:text-[#CBD5E1] dark:data-[state=open]:bg-blue-950 dark:data-[state=open]:ring-blue-700"
        >
          <Bell className="size-[19px]! opacity-100!" aria-hidden="true" />
          {unread > 0 && (
            <span
              aria-hidden="true"
              className="absolute top-0.5 right-0 grid h-4 min-w-4 place-items-center rounded-full bg-[#0078D4] px-1 text-[10px] leading-none font-extrabold text-white ring-2 ring-popover"
            >
              {unread > 9 ? '9+' : unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        aria-label="Notifications"
        align="end"
        alignOffset={-22}
        sideOffset={8}
        collisionPadding={8}
        onEscapeKeyDown={(event) => {
          if (expanded) {
            event.preventDefault()
            setExpanded(false)
            statusButton.current?.focus()
          }
        }}
        className="scrollbar-seamless flex max-h-(--radix-popover-content-available-height) w-[440px] max-w-[calc(100vw-1rem)] flex-col gap-2 border-0 bg-transparent p-0 shadow-none [@media(max-height:620px)]:overflow-y-auto"
      >
        <div className="dashboard-menu flex h-[320px] shrink-0 flex-col overflow-hidden border bg-popover">
          <div className="flex min-h-[63px] shrink-0 flex-wrap items-center gap-x-[9px] border-b px-[18px] max-[400px]:px-3">
            <h2 className="text-[19px] font-black max-[400px]:text-base">Notifications</h2>
            <span
              aria-live="polite"
              className="rounded-[7px] bg-[#E6F2FF] px-2 text-[13px] leading-[23px] font-extrabold text-primary dark:bg-blue-950"
            >
              {unread}
              <span className="sr-only"> unread</span>
            </span>
            <button
              type="button"
              disabled={!unread}
              onClick={() => markRead(notices.map((n) => n.id))}
              className="ml-auto flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md text-[13.5px] font-extrabold text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:text-muted-foreground disabled:no-underline max-[400px]:text-xs"
            >
              <CheckCheck className="size-[17px] max-[400px]:hidden" /> Mark all as read
            </button>
          </div>
          <div
            ref={list}
            tabIndex={-1}
            className="scrollbar-seamless min-h-0 flex-1 overflow-y-auto overscroll-contain border-b outline-none"
          >
            {notices.map((notice) => {
              const [Icon, color] = icons[notice.kind]
              const fresh = !seen.has(notice.id)
              return (
                <div
                  key={notice.id}
                  className={cn(
                    'flex items-center border-b pr-1.5 last:border-b-0 hover:bg-muted',
                    fresh && 'bg-accent'
                  )}
                >
                  <Link
                    to={notice.to}
                    search={{ org: orgId, ws: wsId, ...notice.search }}
                    onClick={() => {
                      markRead([notice.id])
                      close()
                    }}
                    className="flex min-h-[76px] min-w-0 flex-1 items-center gap-3 py-2.5 pl-[17px] leading-[1.4] wrap-anywhere focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset max-[400px]:gap-2 max-[400px]:pl-3"
                  >
                    <span
                      className={cn(
                        'grid size-[38px] shrink-0 place-items-center rounded-[11px]',
                        color
                      )}
                    >
                      <Icon className="size-[19px]" aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-x-1.5">
                        <span className="min-w-[8rem] flex-1 text-[14.5px] font-extrabold">
                          {notice.title}
                        </span>
                        <span className="flex items-center gap-1.5 text-[12.5px] font-semibold text-muted-foreground">
                          {fresh && (
                            <span className="size-[7px] rounded-full bg-[#0078D4]">
                              <span className="sr-only">Unread</span>
                            </span>
                          )}
                          {received(notice.at)}
                        </span>
                      </span>
                      <span className="mt-[5px] block text-sm leading-[1.4] font-semibold text-muted-foreground">
                        {notice.detail}
                      </span>
                    </span>
                  </Link>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Dismiss ${notice.title}`}
                    title="Dismiss"
                    onClick={() => dismiss(notice.id)}
                    className="size-9! shrink-0 text-muted-foreground max-md:size-11! pointer-coarse:size-11!"
                  >
                    <X className="size-4!" aria-hidden="true" />
                  </Button>
                </div>
              )
            })}
            {accounts.failed || (allowed && (jobs.isError || alerts.isError)) ? (
              <p role="alert" className="px-5 py-4 text-sm font-semibold text-muted-foreground">
                Some notifications are unavailable. Refresh the page to retry.
              </p>
            ) : (
              !notices.length && (
                <p
                  role="status"
                  className="px-5 py-8 text-center text-sm font-semibold text-muted-foreground"
                >
                  {accounts.loading || (allowed && jobs.isPending)
                    ? 'Loading notifications…'
                    : 'No notifications yet.'}
                </p>
              )
            )}
          </div>
          <div className="flex min-h-[50px] shrink-0 items-center pr-2">
            <Link
              to="/settings/account/notifications"
              onClick={close}
              className="flex min-h-[50px] flex-1 items-center gap-[9px] px-[19px] text-[14.5px] font-bold hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              <Settings className="size-[17px] text-muted-foreground" />
              Notification settings
              <ChevronRight className="ml-auto size-4 text-muted-foreground" />
            </Link>
            {wsId && (
              <Button
                ref={statusButton}
                variant="ghost"
                size="icon"
                aria-label="Indexing status"
                aria-expanded={expanded}
                aria-controls={expanded ? statusId : undefined}
                title="Indexing status"
                onClick={() => setExpanded(!expanded)}
                className="relative size-9! rounded-[10px]! text-muted-foreground aria-expanded:bg-[#E3F0FF] aria-expanded:text-primary aria-expanded:ring-1 aria-expanded:ring-inset aria-expanded:ring-[#BDDAFA] max-md:size-11! pointer-coarse:size-11! dark:aria-expanded:bg-accent dark:aria-expanded:ring-blue-700"
              >
                <Activity className="size-[19px]! opacity-100!" aria-hidden="true" />
                {!!(failed || warnings || active || paused) && (
                  <span
                    aria-hidden="true"
                    className={cn(
                      'absolute top-1.5 right-1.5 size-[7px] rounded-full ring-2 ring-popover',
                      failed
                        ? 'bg-[#BE3A31]'
                        : warnings
                          ? 'bg-[#B45309]'
                          : active
                            ? 'bg-[#0078D4]'
                            : 'bg-[#64748B]'
                    )}
                  />
                )}
              </Button>
            )}
          </div>
        </div>
        {wsId && expanded && (
          <WorkspaceIndexing
            id={statusId}
            org={orgId}
            ws={wsId}
            sync={sync}
            summary={summary}
            onNavigate={close}
          />
        )}
      </PopoverContent>
    </Popover>
  )
}
