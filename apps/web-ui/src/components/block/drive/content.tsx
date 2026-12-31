import { toastAxiosError } from '@cloudrive/shared/lib'
import { Button } from '@cloudrive/shared/ui'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@cloudrive/shared/ui'
import { IconFolder } from '@tabler/icons-react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useEffect, useState, useRef } from 'react'

import type { DriveEntry, FailedAccount } from '@/lib/api/services/types/s3'

import { listingLabels } from '@/components/layout/account-labels'
import { accountName as cleanName } from '@/components/layout/account-name'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'
import { childrenQuery701 } from '@/lib/api/queries/files701'
import { entryKey } from '@/lib/api/services/types/s3'

import { SelectedFileActions, DriveMenu, DriveToolbar, useDriveActions } from './drive-actions'
import {
  canSelect,
  collapseGoogleCopies,
  displayEntries,
  splitPoolEntries,
  filePage,
  listBatchSize,
  pageSize,
  selectRange,
} from './drive-display'
import { DriveFilters, useDriveFilters, writeAccount } from './drive-filters'
import { groupEntries } from './drive-group'
import { BrowseHeading, FirstConnection, SelectionSummary } from './drive-header'
import { DriveNavigation } from './drive-navigation'
import { DrivePagination } from './drive-pagination'
import { DriveViewToggle, useDriveDisplay } from './drive-view-toggle'
import { DriveEntries, DriveRowsSkeleton } from './drive-views'
import { Files701Toolbar, uniqueEntries701 } from './files701'
import { Transfer702 } from './transfer702'
import { useVirtualDrives, VirtualDrivesSection } from './virtual-drives'

export default function DriveContent() {
  const { wsId } = useWorkspaceContext()
  const listRef = useRef<HTMLDivElement>(null)
  const [queueHost, setQueueHost] = useState<HTMLDivElement | null>(null)
  const filters = useDriveFilters()
  const [
    { account, prefix: raw, folderId: rawId, accounts, providers, q, group, type, time },
    set,
  ] = filters
  const segments = account ? raw.split('/').filter(Boolean) : []
  const prefix = segments.length ? segments.join('/') + '/' : ''
  const folderId = account && prefix ? rawId : ''
  const term = q.trim()
  const searching = !!term
  const showDrives =
    !account && !searching && !accounts && !providers && type === 'all' && time === 'all'
  const drives = useVirtualDrives(showDrives)
  const [originalsWorkspace, setOriginalsWorkspace] = useState<string>()
  const revealed = !!wsId && originalsWorkspace === wsId
  const actions = useDriveActions(wsId, searching ? '' : prefix, true)
  const { view, setView, sort, changeSort } = useDriveDisplay()
  const context = JSON.stringify([
    wsId,
    actions.role,
    account,
    prefix,
    folderId,
    accounts,
    providers,
    q,
    time,
    type,
    group,
    revealed,
  ])
  const [anchor, setAnchor] = useState('')
  const [selection, setSelection] = useState({ context, ids: new Set<string>() })
  if (selection.context !== context) {
    setAnchor('')
    setSelection({ context, ids: new Set() })
  }
  const checked = selection.context === context ? selection.ids : new Set<string>()
  const select = (id: string) => {
    setAnchor(id)
    setSelection({ context, ids: new Set(id ? [id] : []) })
  }
  const clearSelection = () => select('')
  const pageContext = JSON.stringify([context, sort])
  const [position, setPosition] = useState({ pageContext, page: 0 })
  if (position.pageContext !== pageContext) setPosition({ pageContext, page: 0 })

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
  const batch = listBatchSize(sort, type, time, group)
  const list = useInfiniteQuery({
    ...queries.drive.list(wsId, prefix, ...scope, batch),
    enabled: !!wsId && !searching && !folderId,
  })
  const search = useInfiniteQuery(
    queries.drive.search(wsId, term === debounced ? term : '', ...scope)
  )
  const children = useInfiniteQuery({
    ...childrenQuery701(wsId, account, folderId, prefix),
    enabled: !!wsId && !!folderId && !searching,
  })
  const query = searching ? search : folderId ? children : list
  const pages = query.data?.pages ?? []
  const listing = uniqueEntries701(
    pages.flatMap((page) => page.data),
    actions.prefix
  )
  const names = listingLabels(actions.names, listing)
  const named = listing.map((entry) => ({ ...entry, account_name: names.get(entry.account_id)! }))
  // Account views, including grouping by account, list everything each account holds.
  const byAccount = !!account || group === 'account'
  // A failed pool refresh cannot vouch for access, so every original stays listed.
  const split = splitPoolEntries(named, byAccount || drives.query.isError ? [] : drives.pools)
  const listed = revealed ? named : split.rest
  const entries = byAccount ? named : collapseGoogleCopies(listed)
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
  const accountName = (id: string) => names.get(id) ?? 'Account · ' + id.slice(-6)
  // Search and folders opened by ID are not the list query, so they still sort.
  const filtered = displayEntries(entries, type, time, sort, query === list && batch === pageSize)
  const selectedEntries = filtered.filter((e) => checked.has(entryKey(e, actions.prefix)))
  const current = selectedEntries.length === 1 ? selectedEntries[0] : undefined
  const selected = current ? entryKey(current, actions.prefix) : ''
  const openFolder = (path: string, id: string, folderId?: string) =>
    void set(
      {
        account: id,
        folderId: folderId ?? null,
        prefix: path + '/',
        q: null,
        type: null,
        time: null,
      },
      { history: 'push' }
    )
  const ordered = groupEntries(filtered, group).flatMap((g) => g.entries)
  const { page, start, end } = filePage(filtered.length, position.page)
  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = 0
  }, [page, pageContext])
  // Drops and filters after a backend batch can short the page; fetch on
  // until it fills or the listing ends, so each page keeps 25 rows.
  const { hasNextPage, isFetching, isError, fetchNextPage } = query
  useEffect(() => {
    if (hasNextPage && !isFetching && !isError && filtered.length < (page + 1) * pageSize)
      void fetchNextPage()
  }, [filtered.length, page, pages.length, hasNextPage, isFetching, isError, fetchNextPage])
  const visible = ordered.slice(start, end)
  const selectable = visible.filter(canSelect).map((e) => entryKey(e, actions.prefix))
  const selectedOnPage = selectable.filter((id) => checked.has(id)).length
  const toggle = (id: string, range = false) => {
    setSelection({ context, ids: selectRange(selectable, range ? anchor : '', id, checked) })
    if (!range) setAnchor(id)
  }
  function togglePage() {
    const ids = new Set(checked)
    for (const id of selectable) {
      if (selectedOnPage === selectable.length) ids.delete(id)
      else ids.add(id)
    }
    setAnchor('')
    setSelection({ context, ids })
  }
  const total =
    !searching && type === 'all' && time === 'all' && query.hasNextPage
      ? filtered.length + Math.max(0, (pages[0]?.metadata.total ?? named.length) - named.length)
      : filtered.length
  const selecting = selectedEntries.length > 0
  const props = {
    actions,
    entries: filtered,
    groups: groupEntries(visible, group),
    pageSelection: { count: selectable.length, selected: selectedOnPage, toggle: togglePage },
    groupByAccount: group === 'account',
    starredSet,
    onOpenFolder: openFolder,
    onToggleStar: toggleEntry,
    starBusy: star.isPending,
  }
  const virtualDrives = showDrives && (
    <VirtualDrivesSection
      drives={drives}
      shortcuts={split.shortcuts}
      originals={split.hidden}
      revealed={revealed}
      toggleOriginals={() => {
        clearSelection()
        setOriginalsWorkspace(revealed ? undefined : wsId)
      }}
    />
  )
  const notes = (
    <>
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
                    (actions.names.get(f.account_id) ??
                      cleanName(f.account_name, undefined, f.provider_slug)) +
                    ' (' +
                    f.reason +
                    ')'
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
                {
                  account: id,
                  folderId: null,
                  prefix: null,
                  q: null,
                  type: null,
                  time: null,
                },
                { history: 'push' }
              )
            }
          >
            Open the account to see everything.
          </button>
        </p>
      ))}
    </>
  )
  if (!wsId) {
    return (
      <div className="flex flex-col gap-4">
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
  const first =
    showDrives &&
    actions.accountsLoaded &&
    !actions.accounts.length &&
    query.isSuccess &&
    !listing.length &&
    !failures.size &&
    !drives.pools.length &&
    !drives.query.isError &&
    !pages.some((p) => p.metadata.partial)
  return (
    <div className="relative min-h-0 min-w-0 flex-1 font-nunito text-[#14243C] dark:text-foreground lg:mx-6 lg:mt-1 lg:-mb-1">
      <div className="@container/toolbar absolute inset-0 flex flex-col gap-3 overflow-y-auto text-sm [--muted-foreground:#465f7c] [--primary:#0078d4] dark:[--muted-foreground:#d1dbea] dark:[--primary:#9addff]">
        {first ? (
          <FirstConnection key={wsId} wsId={wsId} />
        ) : (
          <>
            <div
              className={
                selecting
                  ? 'flex min-h-10 shrink-0 flex-wrap items-center gap-x-2 rounded-[10px] bg-[#E9F3FF] px-2 font-bold text-[#074F92] dark:bg-primary/10 dark:text-primary [&_button]:font-bold [&_button]:text-inherit max-md:[&_button]:min-h-11 max-md:gap-x-1 max-md:[&_button]:px-1.5 max-md:[&_button]:text-[13px]'
                  : 'flex min-h-10 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 max-sm:gap-x-1'
              }
            >
              {selecting ? (
                <SelectionSummary entries={selectedEntries} clear={clearSelection} />
              ) : (
                <BrowseHeading
                  actions={actions}
                  refresh={() => {
                    void query.refetch()
                    void actions.refreshAccounts()
                    if (drives.visible) void drives.query.refetch()
                  }}
                  busy={query.isFetching || invalid || (searching && term !== debounced)}
                />
              )}
              <div hidden={selecting}>
                <DriveToolbar
                  variant="hero"
                  key={wsId}
                  actions={actions}
                  queueHost={queueHost}
                  filter={writeAccount(filters[0])}
                  context={context}
                />
              </div>
              <Transfer702
                key={context}
                wsId={wsId}
                prefix={prefix}
                entries={selectedEntries}
                clearSelection={clearSelection}
              />
              {selectedEntries.length > 1 && (
                <SelectedFileActions
                  key={'actions' + context}
                  entries={selectedEntries}
                  actions={actions}
                />
              )}
              <Files701Toolbar
                selectLoaded={() =>
                  setSelection({
                    context,
                    ids: new Set(
                      filtered.filter(canSelect).map((e) => entryKey(e, actions.prefix))
                    ),
                  })
                }
                files={actions.files}
                entries={selectedEntries}
                account={writeAccount(filters[0])}
                folder={{ id: folderId, prefix }}
                clearSelection={clearSelection}
                editable={actions.targets.map((t) => t.id)}
              />
              {current && !current.read_only && !current.unlinked && (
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
                            current.account_id,
                            current.provider_slug === 'google_drive' ? current.id : undefined
                          )
                      : undefined
                  }
                />
              )}
            </div>
            {account && (
              <DriveNavigation
                key={wsId}
                filters={filters}
                name={accountName(account)}
                brand={actions.byAccount.get(account)?.brand}
                slug={actions.byAccount.get(account)?.slug ?? entries[0]?.provider_slug}
                segments={segments}
                folderIds={children.data?.pages[0].metadata.ids ?? undefined}
              />
            )}
            <div className="flex min-h-10 shrink-0 flex-wrap items-center gap-2.5 max-md:gap-0.5 [&>button]:h-[38px] [&>button]:rounded-[10px] [&>button]:border [&>button]:border-border [&>button]:font-bold [&>button]:shadow-none lg:[&>button]:px-3.5 [&>button_svg]:size-4 [&>button_svg]:text-muted-foreground max-md:[&_button]:min-h-11 max-md:[&_button]:min-w-11">
              <DriveFilters
                browse
                filters={filters}
                readable={actions.readable}
                sort={sort}
                changeSort={changeSort}
              />
              <DriveViewToggle view={view} setView={setView} />
            </div>
            <div className="flex min-h-[min(32dvh,180px)] flex-1 flex-col overflow-hidden rounded-[15px] border">
              <div key={context} className="@container flex min-h-0 flex-1 flex-col">
                <DriveEntries
                  ref={listRef}
                  {...props}
                  groups={
                    invalid ||
                    query.isLoading ||
                    (searching && term !== debounced) ||
                    !filtered.length
                      ? []
                      : props.groups
                  }
                  grid={view === 'grid'}
                  showAccount={!account && group !== 'account'}
                  checked={checked}
                  toggle={toggle}
                  selected={selected}
                  select={select}
                  sort={sort}
                  changeSort={changeSort}
                >
                  {virtualDrives}
                  {notes}
                  {invalid ? (
                    <p className="p-5">Enter 2 to 200 characters to search.</p>
                  ) : query.isLoading || (searching && term !== debounced) ? (
                    <DriveRowsSkeleton grid={view === 'grid'} />
                  ) : !filtered.length ? (
                    <p className="py-12 text-center text-sm text-muted-foreground max-md:[@media(max-height:24rem)]:py-0">
                      {query.isError || failures.size
                        ? 'No entries available.'
                        : entries.length || searching
                          ? 'No matching entries on loaded pages.'
                          : split.hidden
                            ? 'All loaded items are in the virtual drives above.'
                            : 'No files yet.'}
                    </p>
                  ) : null}
                </DriveEntries>
              </div>
              {pages.length > 0 && (
                <DrivePagination
                  page={page}
                  start={start}
                  end={end}
                  total={total}
                  count={filtered.length}
                  searching={searching}
                  busy={query.isFetching}
                  loading={query.isFetchingNextPage}
                  account={
                    actions.targets.some((t) => t.id === account) ? writeAccount(filters[0]) : ''
                  }
                  go={(page) => setPosition({ pageContext, page })}
                  loadMore={
                    query.hasNextPage
                      ? async () => !(await query.fetchNextPage()).isError
                      : undefined
                  }
                />
              )}
            </div>
            <div
              ref={setQueueHost}
              className="flex max-h-[35%] shrink-0 justify-end overflow-y-auto empty:hidden"
            />
          </>
        )}
      </div>
    </div>
  )
}
