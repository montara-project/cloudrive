import { formatBytes } from '@cloudrive/shared/lib'
import { BusyLabel, Button } from '@cloudrive/shared/ui'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { poolQueries } from '@/lib/api/queries/pools'

import { actionLabel, reasonLabel } from './pool-model'
import { isDenied, Notice } from './pool-parts'

const PAGE = 20

export function PoolHistory({ wsId, poolId }: { wsId: string; poolId?: string }) {
  const [page, setPage] = useState(1)
  const history = useQuery({
    ...poolQueries.history(wsId, poolId, page),
    placeholderData: keepPreviousData,
  })
  if (history.isPending) return <BusyLabel>Loading history…</BusyLabel>
  if (!history.data || isDenied(history.error))
    return <Notice error={history.error} retry={() => void history.refetch()} />
  const { data, metadata } = history.data
  const pages = Math.max(1, Math.ceil(metadata.total / PAGE))
  return (
    <section aria-label="Pool history" aria-busy={history.isFetching} className="space-y-3">
      {history.isError && <Notice error={history.error} retry={() => void history.refetch()} />}
      {data.length ? (
        <ol className="divide-y rounded-xl border">
          {data.map((event) => (
            <li
              key={event.id}
              data-pool-event={event.action}
              className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 p-3"
            >
              <div className="min-w-0 wrap-anywhere">
                <p className="font-medium">{actionLabel(event.action)}</p>
                {event.file_name && (
                  <p>
                    {event.file_name}
                    {event.size_bytes !== null && ` · ${formatBytes(event.size_bytes)}`}
                  </p>
                )}
                {!poolId && <p className="text-muted-foreground">{event.pool_name}</p>}
                {event.account_name && (
                  <p className="text-muted-foreground">{event.account_name}</p>
                )}
                {event.reason && (
                  <p className="text-muted-foreground">
                    {event.action === 'upload_failover' && event.reason === 'quota'
                      ? 'The first account ran out of space.'
                      : reasonLabel(event.reason)}
                  </p>
                )}
              </div>
              <time dateTime={event.created_at} className="text-xs text-muted-foreground">
                {new Date(event.created_at).toLocaleString()}
              </time>
            </li>
          ))}
        </ol>
      ) : (
        <p>No activity yet.</p>
      )}
      {(pages > 1 || page > 1) && (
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
