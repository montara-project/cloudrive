import { Badge, BusyLabel, Button } from '@cloudrive/shared/ui'
import { IconFolderShare, IconRefresh } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import type { PoolSuggestion } from '@/lib/api/models/pools'

import { poolQueries } from '@/lib/api/queries/pools'

import {
  filterPoolSuggestions,
  formatOwnerLabel,
  paginateItems,
  summarizeSuggestionIssues,
} from './pool-model'
import { isDenied, Notice } from './pool-parts'

const PAGE_SIZE = 10

type Props = {
  wsId: string
  userId: string
  existingFolderIds: ReadonlySet<string>
  onReview: (candidate: PoolSuggestion) => void
  onDenied: () => void
}

export function PoolSuggestions({ wsId, userId, existingFolderIds, onReview, onDenied }: Props) {
  const [page, setPage] = useState(1)
  const deniedNotified = useRef(false)
  const query = useQuery(poolQueries.suggestions(wsId, userId))
  const denied = isDenied(query.error)

  useEffect(() => {
    if (denied && !deniedNotified.current) {
      deniedNotified.current = true
      onDenied()
    } else if (!denied) {
      deniedNotified.current = false
    }
  }, [denied, onDenied])

  const rescan = () => {
    setPage(1)
    void query.refetch()
  }

  const visible = query.data ? filterPoolSuggestions(query.data.data, existingFolderIds) : []
  const paged = paginateItems(visible, page, PAGE_SIZE)
  const meta = query.data?.metadata
  const notes = meta ? summarizeSuggestionIssues(meta) : []

  return (
    <section
      aria-label="Suggested shared folders"
      aria-busy={query.isFetching}
      className="space-y-3 rounded-2xl border bg-card p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <h2 className="text-base font-semibold">Suggested shared folders</h2>
          <p className="text-xs text-muted-foreground">
            Detected across your connected Google Drive accounts. Review before creating a pool.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={query.isFetching}
          onClick={rescan}
        >
          <IconRefresh className={query.isFetching ? 'animate-spin' : undefined} />
          Rescan
        </Button>
      </div>

      {query.isPending ? (
        <BusyLabel>Scanning connected accounts for shared folders…</BusyLabel>
      ) : denied ? (
        <Notice error={query.error} retry={() => void query.refetch()} />
      ) : query.isError ? (
        <div className="space-y-1 text-sm">
          <Notice error={query.error} retry={() => void query.refetch()} />
          <p className="text-xs text-muted-foreground">
            You can still add a folder manually with New pool.
          </p>
        </div>
      ) : (
        <>
          {notes.length > 0 && (
            <div
              role="status"
              className="space-y-1 rounded-xl border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-muted-foreground"
            >
              {notes.map((note) => (
                <p key={note}>{note}</p>
              ))}
            </div>
          )}

          {paged.items.length ? (
            <ul className="grid gap-2 @2xl:grid-cols-2">
              {paged.items.map((item) => (
                <li key={item.folder_id} className="min-w-0">
                  <button
                    type="button"
                    onClick={() => onReview(item)}
                    className="flex h-full w-full cursor-pointer items-start justify-between gap-3 rounded-xl border bg-background p-3 text-left transition-colors hover:bg-accent/40 focus-visible:ring-2"
                  >
                    <div className="flex min-w-0 items-start gap-2.5">
                      <IconFolderShare className="mt-0.5 size-4 shrink-0 text-primary" />
                      <div className="min-w-0 space-y-1">
                        <p className="font-medium wrap-anywhere">{item.name}</p>
                        <p className="text-xs text-muted-foreground wrap-anywhere">
                          Owned by {formatOwnerLabel(item.owner)}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge appearance="light" variant="secondary" size="sm">
                            {item.eligible_account_count} eligible
                          </Badge>
                          <span className="text-xs text-muted-foreground">
                            {item.owner_account_count} owner · {item.member_account_count}{' '}
                            {item.member_account_count === 1 ? 'editor' : 'editors'}
                          </span>
                        </div>
                      </div>
                    </div>
                    <span className="shrink-0 text-xs font-medium text-primary">Review</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-muted-foreground">
              {meta?.partial
                ? 'No matching folders were confirmed from the accounts that responded. Try rescanning or use New pool.'
                : 'No new shared folders detected right now. Share a folder in Google Drive as Editor or use New pool.'}
            </p>
          )}

          {paged.totalPages > 1 && (
            <nav
              aria-label="Suggested folder pages"
              className="flex flex-wrap items-center justify-end gap-2"
            >
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={paged.page === 1}
                onClick={() => setPage(paged.page - 1)}
              >
                Previous
              </Button>
              <span className="text-xs text-muted-foreground">
                {paged.page} / {paged.totalPages}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={paged.page >= paged.totalPages}
                onClick={() => setPage(paged.page + 1)}
              >
                Next
              </Button>
            </nav>
          )}
        </>
      )}
    </section>
  )
}
