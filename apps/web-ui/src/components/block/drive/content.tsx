import { cn, toastAxiosError } from '@cloudrive/shared/lib'
import { Button } from '@cloudrive/shared/ui'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@cloudrive/shared/ui'
import { IconFolder, IconLayoutGrid, IconList } from '@tabler/icons-react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { subDays } from 'date-fns'
import { useEffect, useState } from 'react'

import type { DriveEntry, FailedAccount } from '@/lib/api/services/types/s3'

import PageHeader from '@/components/layout/page-header'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'

import { fileCategory } from '../dashboard/file-category'
import { DriveToolbar, useDriveActions } from './drive-actions'
import { DriveFilters, useDriveFilters } from './drive-filters'
import { groupEntries } from './drive-group'
import { DriveGridView, DriveListView, DriveRowsSkeleton } from './drive-views'

function DrivePathBreadcrumb({
  account,
  segments,
  onSelect,
}: {
  account: string
  segments: string[]
  onSelect: (target: string | null) => void
}) {
  return (
    <nav className="flex flex-wrap items-center gap-1 text-sm" aria-label="Folder path">
      <button
        type="button"
        onClick={() => onSelect(null)}
        className="cursor-pointer rounded-md px-1.5 py-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        All Files
      </button>{' '}
      /{' '}
      <button className="hover:underline" onClick={() => onSelect('')}>
        {account}
      </button>
      {segments.map((segment, index) => {
        const isLast = index === segments.length - 1
        const target = segments.slice(0, index + 1).join('/') + '/'
        return (
          <span key={target} className="flex items-center gap-1">
            <span className="text-muted-foreground/50">/</span>
            <button
              type="button"
              onClick={() => onSelect(target)}
              className={cn(
                'cursor-pointer rounded-md px-1.5 py-0.5 hover:bg-muted',
                isLast ? 'font-medium' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {segment}
            </button>
          </span>
        )
      })}
    </nav>
  )
}

export default function DriveContent() {
  const { wsId } = useWorkspaceContext()
  const filters = useDriveFilters()
  const [{ account, prefix: raw, accounts, providers, q, group, type, time }, set] = filters
  const segments = account ? raw.split('/').filter(Boolean) : []
  const prefix = segments.length ? segments.join('/') + '/' : ''
  const term = q.trim()
  const searching = !!term
  const actions = useDriveActions(wsId, searching ? '' : prefix)
  const [view, changeView] = useState(() =>
    typeof window !== 'undefined' && window.localStorage.getItem('drive:view') === 'grid'
      ? 'grid'
      : 'list'
  )
  function setView(value: string) {
    changeView(value)
    localStorage.setItem('drive:view', value)
  }
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc')
  const starredSet = new Set(actions.local.ids)
  const star = actions.star
  const toggleStar = actions.local.toggle
  const toggleEntry = (entry: DriveEntry, prefix: string, localKey: string) => {
    if (entry.provider_slug !== 'google_drive' || starredSet.has(localKey))
      return toggleStar(localKey)
    star.mutate(
      {
        account: entry.account_id,
        id: entry.id,
        key: prefix + entry.name,
        starred: !entry.starred,
      },
      { onError: (err) => toastAxiosError(err) }
    )
  }

  const [debounced, setDebounced] = useState(term)
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(term), 350)
    return () => clearTimeout(timer)
  }, [term])
  const scope = [account, account ? '' : accounts, account ? '' : providers] as const
  const list = useInfiniteQuery({
    ...queries.drive.list(wsId, prefix, ...scope),
    enabled: !!wsId && !searching,
  })
  const search = useInfiniteQuery(
    queries.drive.search(wsId, term === debounced ? term : '', ...scope)
  )
  const query = searching ? search : list
  const pages = query.data?.pages ?? []
  const entries = pages.flatMap((page) => page.data)
  const failures = new Map<string, FailedAccount>()
  const truncated = new Set<string>()
  for (const page of pages) {
    const meta = page.metadata as {
      failed_accounts?: FailedAccount[]
      truncated_accounts?: string[]
    }
    for (const failure of meta.failed_accounts ?? []) failures.set(failure.account_id, failure)
    for (const id of meta.truncated_accounts ?? []) truncated.add(id)
  }
  const accountName = (id: string) =>
    actions.readable.find((t) => t.id === id)?.name ??
    entries.find((e) => e.account_id === id)?.account_name ??
    'Selected account'
  const cutoff = subDays(new Date(), time === 'today' ? 1 : time === '7d' ? 7 : 30)
  const matching = entries.filter((e) => {
    if (e.type === 'folder') return type === 'all' || type === 'folders'
    return (
      (time === 'all' || new Date(e.last_modified) > cutoff) &&
      (type === 'all' || fileCategory(e.name, e.content_type) === type)
    )
  })
  const folders = matching
    .filter((entry) => entry.type === 'folder')
    .sort((a, b) => a.name.localeCompare(b.name))
  const files = matching
    .filter((entry) => entry.type === 'file')
    .sort((a, b) =>
      sortDir === 'desc'
        ? new Date(b.last_modified).getTime() - new Date(a.last_modified).getTime()
        : new Date(a.last_modified).getTime() - new Date(b.last_modified).getTime()
    )

  const filtered = [...folders, ...files]
  const openFolder = (path: string, id: string) =>
    void set(
      { account: id, prefix: path + '/', q: null, type: null, time: null },
      { history: 'push' }
    )
  const props = {
    actions,
    entries: filtered,
    groups: groupEntries(filtered, group),
    starredSet,
    onOpenFolder: openFolder,
    onToggleStar: toggleEntry,
    starBusy: star.isPending,
  }
  const header = (
    <PageHeader
      title="All Files"
      description="Manage the storage inside each connected provider account."
      actions={
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            className={cn('rounded-full', view === 'list' && 'bg-primary/10 text-primary')}
            aria-label="List view"
            onClick={() => setView('list')}
          >
            <IconList className="size-4.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className={cn('rounded-full', view === 'grid' && 'bg-primary/10 text-primary')}
            aria-label="Grid view"
            onClick={() => setView('grid')}
          >
            <IconLayoutGrid className="size-4.5" />
          </Button>
        </div>
      }
    />
  )

  if (!wsId) {
    return (
      <div className="flex flex-col gap-5">
        {header}
        <Empty className="rounded-2xl border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <IconFolder />
            </EmptyMedia>
            <EmptyTitle>No workspace selected</EmptyTitle>
            <EmptyDescription>
              Pick a workspace in the sidebar to browse its provider drives.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      </div>
    )
  }

  const invalid = searching && ([...term].length < 2 || [...term].length > 200)
  const virtual = searching || type !== 'all' || time !== 'all' || !account
  return (
    <div className="flex min-w-0 flex-col gap-5">
      {header}
      {account && (
        <DrivePathBreadcrumb
          segments={segments}
          account={accountName(account)}
          onSelect={(path) =>
            void set(
              { account: path === null ? null : account, prefix: path, q: null },
              { history: 'push' }
            )
          }
        />
      )}
      <DriveFilters filters={filters} readable={actions.readable} />
      <DriveToolbar
        key={wsId}
        actions={actions}
        filter={virtual ? '' : account}
        context={JSON.stringify([account, prefix, accounts, providers, q, time, type])}
      />
      {searching && (
        <p className="text-sm text-muted-foreground">
          Searching {account ? accountName(account) : 'selected storage'} across folders.{' '}
          <button className="underline" onClick={() => void set({ q: null })}>
            Clear search
          </button>
        </p>
      )}
      {pages.some((p) => p.metadata.partial) && (
        <p role="alert">Some results could not be verified.</p>
      )}
      {(query.isError || failures.size > 0) && (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm">
          {failures.size > 0
            ? 'Could not load: ' +
              [...failures.values()].map((f) => f.account_name + ' (' + f.reason + ')').join(', ') +
              '.'
            : 'Could not load Drive entries.'}
          <Button
            variant="outline"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            Retry
          </Button>
        </div>
      )}
      {[...truncated].map((id) => (
        <p key={id} className="text-sm">
          Showing first 200 items of {accountName(id)}.{' '}
          <button
            className="underline"
            onClick={() =>
              void set(
                { account: id, prefix: null, q: null, type: null, time: null },
                { history: 'push' }
              )
            }
          >
            Open the account to see everything.
          </button>
        </p>
      ))}
      <div className="rounded-2xl border bg-card">
        {invalid ? (
          <p className="p-5">Enter 2 to 200 characters to search.</p>
        ) : query.isLoading || (searching && term !== debounced) ? (
          <DriveRowsSkeleton />
        ) : !filtered.length ? (
          <p className="py-12 text-center text-sm text-muted-foreground">
            {query.isError || failures.size
              ? 'No entries available.'
              : entries.length || searching
                ? 'No matching entries on loaded pages.'
                : 'No files yet.'}
          </p>
        ) : view === 'list' ? (
          <DriveListView
            {...props}
            sortDir={sortDir}
            onToggleSortDir={() => setSortDir((dir) => (dir === 'desc' ? 'asc' : 'desc'))}
          />
        ) : (
          <DriveGridView {...props} />
        )}
      </div>
      {pages.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
          Showing {filtered.length}
          {!searching ? ' of ' + (pages[0].metadata.total ?? entries.length) : ' results'}
          {query.hasNextPage && (
            <>
              <Button
                variant="outline"
                disabled={query.isFetching}
                onClick={() => void query.fetchNextPage()}
              >
                Load more
              </Button>
              Type, time, grouping and sorting apply to loaded items.
            </>
          )}
        </div>
      )}
    </div>
  )
}
