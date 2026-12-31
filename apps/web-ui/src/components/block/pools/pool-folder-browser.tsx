import { BusyLabel, Button } from '@cloudrive/shared/ui'
import { IconChevronRight, IconFolder } from '@tabler/icons-react'
import { useInfiniteQuery } from '@tanstack/react-query'

import type { Pool } from '@/lib/api/models/pools'

import { poolQueries } from '@/lib/api/queries/pools'

import { isDenied, Notice } from './pool-parts'

export function usePoolFolder(wsId: string, pool: Pool, folderId: string) {
  const query = useInfiniteQuery(
    poolQueries.files(wsId, pool.id, folderId === pool.folder_id ? undefined : folderId)
  )
  const pages = isDenied(query.error) ? [] : (query.data?.pages ?? [])
  const latest = pages.at(-1)?.metadata
  const crumbs = latest?.breadcrumbs?.length
    ? latest.breadcrumbs
    : [{ id: pool.folder_id, name: pool.folder_name }]
  const folders = [
    ...new Map(
      pages
        .flatMap((page) => page.data)
        .filter((item) => item.is_folder)
        .map((item) => [item.id, item])
    ).values(),
  ]
  return { query, crumbs, folders, ready: !!latest && !query.isRefetchError }
}

type Props = {
  view: ReturnType<typeof usePoolFolder>
  /** Folders that cannot be a destination, such as the items being moved. */
  exclude?: string[]
  open: (folderId: string) => void
}

export function PoolFolderBrowser({ view: { query, crumbs, folders }, exclude, open }: Props) {
  const shown = folders.filter((folder) => !exclude?.includes(folder.id))
  return (
    <>
      <nav aria-label="Destination path" className="flex flex-wrap items-center gap-0.5 text-xs">
        {crumbs.map((crumb, index) => (
          <span key={crumb.id} className="flex min-w-0 items-center">
            {index > 0 && <IconChevronRight className="size-3.5 shrink-0 text-muted-foreground" />}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-auto min-h-8 px-1.5 text-xs whitespace-normal wrap-anywhere"
              aria-current={index === crumbs.length - 1 ? 'page' : undefined}
              onClick={() => open(crumb.id)}
            >
              {crumb.name}
            </Button>
          </span>
        ))}
      </nav>

      <div className="scrollbar-seamless max-h-60 overflow-y-auto rounded-xl border border-[#C6D8F0] dark:border-input">
        {query.isPending ? (
          <div className="p-3">
            <BusyLabel>Loading folders…</BusyLabel>
          </div>
        ) : query.isError ? (
          <div className="p-3">
            <Notice error={query.error} retry={() => void query.refetch()} />
          </div>
        ) : shown.length === 0 ? (
          <p className="p-3 text-xs text-muted-foreground">
            {query.hasNextPage ? 'No subfolders loaded yet.' : 'No subfolders here.'}
          </p>
        ) : (
          <ul className="divide-y">
            {shown.map((folder) => (
              <li key={folder.id}>
                <button
                  type="button"
                  onClick={() => open(folder.id)}
                  className="flex min-h-11 w-full cursor-pointer items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-accent focus-visible:bg-accent"
                >
                  <IconFolder className="size-4 shrink-0 text-primary" />
                  <span className="min-w-0 flex-1 wrap-anywhere">{folder.name}</span>
                  <IconChevronRight className="size-4 shrink-0 text-muted-foreground" />
                </button>
              </li>
            ))}
          </ul>
        )}
        {query.hasNextPage && (
          <div className="border-t p-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={query.isFetchingNextPage}
              onClick={() => void query.fetchNextPage()}
            >
              Load more
            </Button>
          </div>
        )}
      </div>
    </>
  )
}
