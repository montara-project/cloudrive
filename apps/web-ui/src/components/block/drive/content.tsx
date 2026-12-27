import { cn, toastAxiosError } from '@cloudrive/shared/lib'
import { Button } from '@cloudrive/shared/ui'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@cloudrive/shared/ui'
import { IconFolder, IconLayoutGrid, IconList, IconX } from '@tabler/icons-react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { subDays } from 'date-fns'
import { useEffect, useState } from 'react'

import type { DriveEntry, FailedAccount } from '@/lib/api/services/types/s3'

import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'
import { entryKey } from '@/lib/api/services/types/s3'

import { fileCategory } from '../dashboard/file-category'
import { DriveMenu, DriveToolbar, useDriveActions } from './drive-actions'
import { DriveQuota } from './drive-destination'
import { sortEntries, type SortOrder, type SortField } from './drive-display'
import { DriveFilters, useDriveFilters, writeAccount } from './drive-filters'
import { groupEntries } from './drive-group'
import { DriveNavigation } from './drive-navigation'
import { DriveEntries, DriveRowsSkeleton } from './drive-views'

export default function DriveContent() {
  const { wsId } = useWorkspaceContext()
  const [queueHost, setQueueHost] = useState<HTMLDivElement | null>(null)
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
  const [sort, setSort] = useState<SortOrder>({ field: 'modified', direction: 'desc' })
  function changeSort(field: SortField) {
    setSort({
      field,
      direction:
        sort.field === field
          ? sort.direction === 'desc'
            ? 'asc'
            : 'desc'
          : field === 'name'
            ? 'asc'
            : 'desc',
    })
  }
  const context = JSON.stringify([wsId, account, prefix, accounts, providers, q, time, type])
  const [selection, setSelection] = useState({ context, id: '' })
  const selected = selection.context === context ? selection.id : ''
  const select = (id: string) => setSelection({ context, id })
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
  const entries = pages
    .flatMap((page) => page.data)
    .map((entry) => ({
      ...entry,
      account_name: actions.names.get(entry.account_id) ?? entry.account_name,
    }))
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
    actions.names.get(id) ??
    entries.find((e) => e.account_id === id)?.account_name ??
    'Account · ' + id.slice(-6)
  const cutoff = subDays(new Date(), time === 'today' ? 1 : time === '7d' ? 7 : 30)
  const matching = entries.filter((e) => {
    if (e.type === 'folder') return type === 'all' || type === 'folders'
    return (
      (time === 'all' || new Date(e.last_modified) > cutoff) &&
      (type === 'all' || fileCategory(e.name, e.content_type) === type)
    )
  })
  const filtered = sortEntries(matching, sort)
  const current = filtered.find((entry) => entryKey(entry, actions.prefix) === selected)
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
  if (!wsId) {
    return (
      <div className="flex flex-col gap-5">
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
  return (
    <div className="relative min-h-0 min-w-0 flex-1">
      <div className="absolute inset-0 flex flex-col text-sm">
        <DriveNavigation
          key={wsId}
          filters={filters}
          name={accountName(account)}
          segments={segments}
        />
        <div className="flex shrink-0 items-center justify-between gap-1 border-t py-2">
          <div className="flex min-w-0 items-center gap-1">
            <DriveToolbar
              key={wsId}
              actions={actions}
              queueHost={queueHost}
              filter={writeAccount(filters[0])}
              context={context}
            />
            {current && !current.read_only && !current.unlinked && (
              <>
                <DriveMenu
                  toolbar
                  key={selected}
                  entry={current}
                  entries={filtered}
                  actions={actions}
                  openFolder={
                    current.type === 'folder'
                      ? () =>
                          openFolder(
                            (current.prefix ?? actions.prefix) + current.name,
                            current.account_id
                          )
                      : undefined
                  }
                />
                <Button
                  variant="ghost"
                  size="icon"
                  className="hidden size-8 md:flex"
                  aria-label="Clear selection"
                  onClick={() => select('')}
                >
                  <IconX />
                </Button>
              </>
            )}
          </div>
          <div className="flex items-center">
            <DriveFilters
              filters={filters}
              readable={actions.readable}
              sort={sort}
              changeSort={changeSort}
            />
            <div className="ml-1 flex rounded-lg bg-muted p-0.5">
              {(
                [
                  ['list', IconList, 'List view'],
                  ['grid', IconLayoutGrid, 'Grid view'],
                ] as const
              ).map(([value, Icon, label]) => (
                <Button
                  key={value}
                  variant="ghost"
                  size="icon"
                  className={cn('size-7', view === value && 'bg-background text-primary shadow-sm')}
                  aria-label={label}
                  aria-pressed={view === value}
                  title={label}
                  onClick={() => setView(value)}
                >
                  <Icon />
                </Button>
              ))}
            </div>
          </div>
        </div>
        <div
          key={context}
          className="@container min-h-0 flex-1 scroll-pt-10 overflow-y-auto overscroll-contain"
        >
          {searching && (
            <p className="break-words pb-2 text-sm text-muted-foreground">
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
                  [...failures.values()]
                    .map(
                      (f) =>
                        (actions.names.get(f.account_id) ?? f.account_name) + ' (' + f.reason + ')'
                    )
                    .join(', ') +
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
          <div>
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
            ) : (
              <DriveEntries
                {...props}
                grid={view === 'grid'}
                showAccount={!account && group !== 'account'}
                selected={selected}
                select={select}
                sort={sort}
                changeSort={changeSort}
              />
            )}
          </div>
        </div>
        <div ref={setQueueHost} className="flex max-h-[35%] shrink-0 justify-end overflow-y-auto" />
        {pages.length > 0 && (
          <div
            className="flex max-h-24 flex-wrap items-center gap-2 overflow-y-auto border-t py-2 text-xs text-muted-foreground"
            role="status"
          >
            {current && (
              <button className="flex items-center gap-1 text-primary" onClick={() => select('')}>
                1 selected <IconX className="size-3" />
              </button>
            )}
            {filtered.length}{' '}
            {!searching ? ' of ' + (pages[0].metadata.total ?? entries.length) : ' results'}
            {!searching && ' items'}
            {writeAccount(filters[0]) && actions.targets.some((t) => t.id === account) && (
              <DriveQuota account={account} />
            )}
            {query.hasNextPage && (
              <>
                <Button
                  variant="outline"
                  disabled={query.isFetching}
                  onClick={() => void query.fetchNextPage()}
                >
                  Load more
                </Button>
                <span className="hidden md:inline">
                  Filters, grouping and sorting apply to loaded items.
                </span>
              </>
            )}
            {actions.targets.length > 0 && (
              <span className="ml-auto hidden md:inline">Drop files to upload · 64 MiB each</span>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
