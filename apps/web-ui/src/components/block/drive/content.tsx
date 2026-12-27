import { cn, toastAxiosError } from '@cloudrive/shared/lib'
import { Button } from '@cloudrive/shared/ui'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@cloudrive/shared/ui'
import { Input } from '@cloudrive/shared/ui'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@cloudrive/shared/ui'
import { IconFolder, IconLayoutGrid, IconList, IconSearch } from '@tabler/icons-react'
import { useMutation, useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { isAfter, subDays, subHours } from 'date-fns'
import { useQueryState } from 'nuqs'
import { useEffect, useMemo, useState } from 'react'

import type { DriveEntry } from '@/lib/api/services/types/s3'

import { fileCategory, type FileCategory } from '@/components/block/dashboard/file-category'
import PageHeader from '@/components/layout/page-header'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'

import { DriveToolbar, useDriveActions } from './drive-actions'
import { DriveGridView, DriveListView, DriveRowsSkeleton } from './drive-views'
import { useGoogleAccounts } from './google-accounts'
import { useStarred } from './starred-store'

type TypeFilter = 'all' | 'folders' | FileCategory
type TimeFilter = 'all' | 'today' | '7d' | '30d'

const TYPE_FILTER_LABELS: Record<TypeFilter, string> = {
  all: 'All types',
  folders: 'Folders',
  pdf: 'PDF',
  document: 'Documents',
  spreadsheet: 'Spreadsheets',
  archive: 'Archives',
  image: 'Images',
  video: 'Videos',
  audio: 'Audio',
  code: 'Code',
  other: 'Other',
}

const TIME_FILTER_LABELS: Record<TimeFilter, string> = {
  all: 'All time',
  today: 'Last 24 hours',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
}

function timeCutoff(filter: TimeFilter): Date | null {
  const now = new Date()
  if (filter === 'today') return subHours(now, 24)
  if (filter === '7d') return subDays(now, 7)
  if (filter === '30d') return subDays(now, 30)
  return null
}

function matchesEntry(
  entry: DriveEntry,
  accountFilter: string,
  cutoff: Date | null,
  typeFilter: TypeFilter,
  term: string
): boolean {
  if (accountFilter !== 'all' && entry.account_id !== accountFilter) return false
  if (cutoff && entry.type === 'file' && !isAfter(new Date(entry.last_modified), cutoff)) {
    return false
  }
  if (typeFilter === 'folders') {
    if (entry.type !== 'folder') return false
  } else if (
    typeFilter !== 'all' &&
    (entry.type === 'folder' || fileCategory(entry.name, entry.content_type) !== typeFilter)
  ) {
    return false
  }
  return !term || entry.name.toLowerCase().includes(term)
}

function DriveFilterBar({
  typeFilter,
  accountFilter,
  timeFilter,
  globalSearch,
  search,
  accounts,
  onTypeChange,
  onAccountChange,
  onTimeChange,
  onSearchChange,
}: {
  typeFilter: TypeFilter
  accountFilter: string
  timeFilter: TimeFilter
  globalSearch: boolean
  search: string
  accounts: Array<[string, string]>
  onTypeChange: (value: TypeFilter) => void
  onAccountChange: (value: string) => void
  onTimeChange: (value: TimeFilter) => void
  onSearchChange: (value: string) => void
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Select value={typeFilter} onValueChange={(value) => onTypeChange(value as TypeFilter)}>
          <SelectTrigger className="h-9 w-fit rounded-full px-3.5 text-sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(TYPE_FILTER_LABELS) as TypeFilter[]).map((value) => (
              <SelectItem key={value} value={value}>
                {TYPE_FILTER_LABELS[value]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={accountFilter} onValueChange={onAccountChange}>
          <SelectTrigger className="h-9 w-fit rounded-full px-3.5 text-sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All accounts</SelectItem>
            {accounts.map(([id, name]) => (
              <SelectItem key={id} value={id}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={timeFilter} onValueChange={(value) => onTimeChange(value as TimeFilter)}>
          <SelectTrigger className="h-9 w-fit rounded-full px-3.5 text-sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(TIME_FILTER_LABELS) as TimeFilter[]).map((value) => (
              <SelectItem key={value} value={value}>
                {TIME_FILTER_LABELS[value]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="relative">
        <IconSearch className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={search}
          onChange={(event) => onSearchChange(event.target.value)}
          placeholder={
            globalSearch ? 'Search Google Drive by name...' : 'Search in current folder...'
          }
          aria-label={globalSearch ? 'Search this Google account' : 'Search this folder'}
          className="h-9 w-full rounded-full pl-9 sm:w-72"
        />
      </div>
    </div>
  )
}

function DrivePathBreadcrumb({
  segments,
  onSelect,
}: {
  segments: string[]
  onSelect: (target: string | null) => void
}) {
  if (segments.length === 0) return null

  return (
    <nav className="flex flex-wrap items-center gap-1 text-sm" aria-label="Folder path">
      <button
        type="button"
        onClick={() => onSelect(null)}
        className="cursor-pointer rounded-md px-1.5 py-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        My Drive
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

/**
 * DriveContent is the My Drive browser: one level of every provider account's
 * drive merged per prefix, with type/owner/time filters, name search, and a
 * list/grid toggle. Folder rows navigate deeper via the shareable `prefix`
 * query param.
 */
export default function DriveContent() {
  const { wsId } = useWorkspaceContext()
  const [prefix, setPrefix] = useQueryState('prefix')
  const segments = useMemo(() => (prefix ?? '').split('/').filter(Boolean), [prefix])
  const actions = useDriveActions(wsId, segments.length ? segments.join('/') + '/' : '')
  const [view, setView] = useState<'list' | 'grid'>('list')
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all')
  const [accountFilter, setAccountFilter] = useQueryState('account', { defaultValue: 'all' })
  const [timeFilter, setTimeFilter] = useState<TimeFilter>('all')
  const [search, setSearch] = useState('')
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc')
  const { ids: starred, toggle: toggleStar } = useStarred(wsId)
  const star = useMutation(queries.drive.star(wsId))
  const starredSet = useMemo(() => new Set(starred), [starred])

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

  const google = useGoogleAccounts(wsId)
  const selected = google.accounts.some((a) => a.id === accountFilter)
  const term = selected ? search.trim() : ''
  const [debounced, setDebounced] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(term), 350)
    return () => clearTimeout(timer)
  }, [term])
  const searching = !!term
  const results = useInfiniteQuery(
    queries.drive.metadata(wsId, accountFilter, 'search', term === debounced ? term : '')
  )
  const entriesQuery = useQuery({
    ...queries.drive.list(
      wsId,
      prefix ?? undefined,
      accountFilter === 'all' ? undefined : accountFilter
    ),
    enabled: !!wsId && !searching,
  })
  const entries = useMemo(
    () =>
      searching
        ? (results.data?.pages.flatMap((page) => page.data) ?? [])
        : (entriesQuery.data?.data ?? []),
    [entriesQuery.data, searching, results.data]
  )

  const accounts = useMemo(() => {
    const map = new Map<string, string>()
    google.accounts.forEach((a) => map.set(a.id, a.account_email || a.display_name))
    actions.targets.forEach((t) => map.set(t.id, t.name))
    entries.forEach((entry) => map.set(entry.account_id, entry.account_name))
    if (accountFilter !== 'all' && !map.has(accountFilter))
      map.set(accountFilter, 'Selected account')
    return [...map.entries()]
  }, [entries, actions.targets, accountFilter, google.accounts])

  const filtered = useMemo(() => {
    const cutoff = timeCutoff(timeFilter)
    const term = searching ? '' : search.trim().toLowerCase()
    const matching = entries.filter((entry) =>
      matchesEntry(entry, accountFilter, cutoff, typeFilter, term)
    )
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
    return [...folders, ...files]
  }, [entries, accountFilter, timeFilter, typeFilter, search, searching, sortDir])

  const openFolder = (name: string, account: string) => {
    setSearch('')
    setAccountFilter(account)
    return setPrefix((searching ? name : [...segments, name].join('/')) + '/')
  }

  const header = (
    <PageHeader
      title="My Drive"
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

  const hasFilters = Boolean(
    search || typeFilter !== 'all' || accountFilter !== 'all' || timeFilter !== 'all'
  )
  const emptyText = hasFilters
    ? 'No entries match the current filters.'
    : prefix
      ? 'This folder is empty.'
      : 'No files yet. Files and folders inside your connected provider accounts appear here.'

  return (
    <div className="flex flex-col gap-5">
      {header}
      {!searching && <DriveToolbar actions={actions} filter={accountFilter} />}
      <DriveFilterBar
        typeFilter={typeFilter}
        accountFilter={accountFilter}
        timeFilter={timeFilter}
        globalSearch={selected}
        search={search}
        accounts={accounts}
        onTypeChange={setTypeFilter}
        onAccountChange={setAccountFilter}
        onTimeChange={setTimeFilter}
        onSearchChange={setSearch}
      />
      {searching ? (
        <p className="text-sm text-muted-foreground">
          Searching across the selected Google Drive.{' '}
          <button className="underline" onClick={() => setSearch('')}>
            Back to folder
          </button>
        </p>
      ) : (
        <DrivePathBreadcrumb
          segments={segments}
          onSelect={(path) => {
            if (!path) void setAccountFilter(null)
            void setPrefix(path)
          }}
        />
      )}
      {searching && results.data?.pages.some((page) => page.metadata.partial) && (
        <p role="alert">Some results could not be verified.</p>
      )}
      {(searching ? results : entriesQuery).isError && (
        <p role="alert">
          {isAxiosError(results.error) && results.error.response?.status === 429
            ? 'Google Drive quota exceeded. Try again later.'
            : 'Could not load Drive entries.'}
        </p>
      )}
      <div className="rounded-2xl border bg-card">
        {(searching ? term !== debounced || results.isLoading : entriesQuery.isLoading) ? (
          <DriveRowsSkeleton />
        ) : filtered.length === 0 ? (
          <p className="py-12 text-center text-sm text-muted-foreground">{emptyText}</p>
        ) : view === 'list' ? (
          <DriveListView
            actions={searching ? { ...actions, prefix: '' } : actions}
            entries={filtered}
            starredSet={starredSet}
            sortDir={sortDir}
            onToggleSortDir={() => setSortDir((dir) => (dir === 'desc' ? 'asc' : 'desc'))}
            onOpenFolder={openFolder}
            onToggleStar={toggleEntry}
            starBusy={star.isPending}
          />
        ) : (
          <DriveGridView
            actions={searching ? { ...actions, prefix: '' } : actions}
            entries={filtered}
            starredSet={starredSet}
            onOpenFolder={openFolder}
            onToggleStar={toggleEntry}
            starBusy={star.isPending}
          />
        )}
      </div>
      {searching && results.hasNextPage && (
        <Button
          variant="outline"
          disabled={results.isFetchingNextPage}
          onClick={() => results.fetchNextPage()}
        >
          Load more results
        </Button>
      )}
    </div>
  )
}
