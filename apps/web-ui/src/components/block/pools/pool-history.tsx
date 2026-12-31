import { formatBytes } from '@cloudrive/shared/lib'
import { Button } from '@cloudrive/shared/ui'
import {
  IconAlertTriangle,
  IconArrowUp,
  IconClock,
  IconArrowRight,
  IconCloudUpload,
  IconDatabase,
  IconFolderPlus,
  IconHistory,
  IconUserPlus,
} from '@tabler/icons-react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import type { Pool } from '@/lib/api/models/pools'

import { PageLoading } from '@/components/block/common/page-status'
import { poolQueries } from '@/lib/api/queries/pools'

import { GoogleAccount } from '../drive/shared-controls'
import { formatRelTime } from '../settings/s3-parts'
import { actionLabel, reasonLabel } from './pool-model'
import { isDenied, Notice, poolHeading } from './pool-parts'
import { poolTime } from './pool-time'

const PAGE = 20

const columns = 'items-center gap-x-3 px-4 @min-[48rem]:grid-cols-[1.35fr_1fr_2fr_auto]'

function localZone() {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const locale =
    zone === 'Asia/Jakarta' || zone === 'Asia/Makassar' || zone === 'Asia/Jayapura'
      ? 'id-ID'
      : 'en-US'
  return (
    new Intl.DateTimeFormat(locale, { timeZoneName: 'short' })
      .formatToParts()
      .find((part) => part.type === 'timeZoneName')?.value ?? zone
  )
}

export function PoolHistory({ wsId, pool }: { wsId: string; pool?: Pool }) {
  const poolId = pool?.id
  const owner = pool?.members.find((m) => m.account_id === pool.owner_account_id)
  const [page, setPage] = useState(1)
  const [expanded, setExpanded] = useState(false)
  const history = useQuery({
    ...poolQueries.history(wsId, poolId, page),
    placeholderData: keepPreviousData,
  })
  if (history.isPending) return <PageLoading label="Loading history…" size="section" />
  if (!history.data || isDenied(history.error))
    return <Notice error={history.error} retry={() => void history.refetch()} size="section" />
  const { data, metadata } = history.data
  const pages = Math.max(1, Math.ceil(metadata.total / PAGE))
  const all = !!poolId || expanded
  return (
    <section aria-label="Pool history" aria-busy={history.isFetching} className="space-y-3.5">
      {pool ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className={poolHeading}>Pool activity</h2>
          <span className="font-bold text-muted-foreground">
            {metadata.total} {metadata.total === 1 ? 'event' : 'events'}
          </span>
          <span className="flex items-center gap-2 text-muted-foreground ml-auto">
            <IconClock className="size-4" />
            Local time ({localZone()})
          </span>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between">
          <h2 className={poolHeading}>Recent activity</h2>
          {metadata.total > 4 && (
            <Button
              variant="ghost"
              className="font-bold text-primary px-0"
              aria-expanded={expanded}
              onClick={() => {
                setExpanded(!expanded)
                setPage(1)
              }}
            >
              {expanded ? 'Show less' : 'View all activity'}
              <IconArrowRight />
            </Button>
          )}
        </div>
      )}
      {history.isError && <Notice error={history.error} retry={() => void history.refetch()} />}
      {data.length ? (
        <div className="rounded-[15px] border overflow-hidden">
          {pool && (
            <div
              aria-hidden="true"
              className={
                columns +
                ' hidden @min-[48rem]:grid min-h-[38px] border-b bg-[#f6f9fd] dark:bg-muted text-[13px] font-bold text-muted-foreground'
              }
            >
              <span>Event</span>
              <span>Account</span>
              <span>File or details</span>
              <span className="w-44 text-right">Time</span>
            </div>
          )}
          <ol className="divide-y">
            {(all ? data : data.slice(0, 4)).map((event) => {
              const warning = !!event.reason || event.action === 'upload_failed'
              const added = event.action === 'member_added'
              const started = pool && event.action === 'upload_started'
              const created = event.action === 'created'
              const account =
                event.account_name || (created && (owner?.display_name || owner?.email))
              const Icon = started
                ? IconArrowUp
                : warning
                  ? IconAlertTriangle
                  : added
                    ? IconUserPlus
                    : event.action.startsWith('upload')
                      ? IconCloudUpload
                      : IconFolderPlus
              return (
                <li
                  key={event.id}
                  data-pool-event={event.action}
                  className={
                    pool
                      ? columns + ' grid gap-y-1 min-h-[50px] py-2 wrap-anywhere'
                      : 'grid items-center gap-2 @min-[48rem]:grid-cols-[1.1fr_1.2fr_1fr_auto] px-4 py-2.5 min-h-[54px] wrap-anywhere'
                  }
                >
                  <span
                    className={
                      'flex items-center gap-3 font-bold ' +
                      (pool && warning ? 'text-amber-700 dark:text-amber-300' : '')
                    }
                  >
                    <span
                      className={
                        'grid size-[30px] shrink-0 place-items-center rounded-lg ' +
                        (warning
                          ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
                          : started
                            ? 'bg-muted text-muted-foreground'
                            : added
                              ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                              : 'bg-primary/10 text-primary')
                      }
                    >
                      <Icon className="size-4" />
                    </span>
                    {event.reason === 'disconnected'
                      ? 'Account needs reconnection'
                      : actionLabel(event.action)}
                  </span>
                  {pool && (
                    <span className="font-bold">
                      {account ? <GoogleAccount name={account} /> : '—'}
                    </span>
                  )}
                  <div className="text-muted-foreground empty:hidden @min-[48rem]:empty:block">
                    {event.file_name && (
                      <span>
                        <span className={pool ? 'font-bold text-foreground' : undefined}>
                          {event.file_name}
                        </span>
                        {event.size_bytes !== null && ' · ' + formatBytes(event.size_bytes)}
                      </span>
                    )}
                    {pool && created && pool.folder_name}
                    {pool && added && 'Access to ' + pool.folder_name}
                    {pool && event.reason === 'disconnected' && (
                      <p>Cloudrive lost access to this account.</p>
                    )}
                    {!pool && event.account_name && (
                      <span>
                        {event.file_name ? ' · ' : ''}
                        {event.account_name}
                      </span>
                    )}
                    {event.reason && event.reason !== 'disconnected' && (
                      <p className={pool ? 'text-amber-700 dark:text-amber-300 mt-0.5' : undefined}>
                        {event.action === 'upload_failover' && event.reason === 'quota'
                          ? 'The first account ran out of space.'
                          : reasonLabel(event.reason)}
                      </p>
                    )}
                  </div>
                  {!pool && (
                    <span className="flex gap-2 items-center text-muted-foreground">
                      <IconDatabase className="size-4 shrink-0" />
                      {event.pool_name}
                    </span>
                  )}
                  <time
                    dateTime={event.created_at}
                    title={new Date(event.created_at).toLocaleString()}
                    className={
                      pool
                        ? 'text-muted-foreground @min-[48rem]:w-44 @min-[48rem]:text-right'
                        : 'text-[13px] text-muted-foreground @min-[48rem]:col-start-4 tabular-nums'
                    }
                  >
                    {pool ? poolTime(event.created_at, 'history') : formatRelTime(event.created_at)}
                  </time>
                </li>
              )
            })}
          </ol>
        </div>
      ) : (
        <div className="flex min-h-[208px] flex-col items-center justify-center gap-2 rounded-[15px] border text-center p-4">
          <IconHistory className="size-6 text-muted-foreground" />
          <p className="text-[15px] font-extrabold">No activity yet</p>
          <p className="text-muted-foreground">Pool changes and uploads will appear here.</p>
        </div>
      )}
      {all && (pages > 1 || page > 1) && (
        <nav aria-label="History pages" className="flex flex-wrap items-center justify-end gap-2">
          <Button
            variant="outline"
            disabled={page === 1 || history.isPlaceholderData}
            onClick={() => setPage(page - 1)}
          >
            Previous
          </Button>
          <span>
            {page} / {Math.max(page, pages)}
          </span>
          <Button
            variant="outline"
            disabled={page >= pages || history.isPlaceholderData}
            onClick={() => setPage(page + 1)}
          >
            Next
          </Button>
        </nav>
      )}
    </section>
  )
}
