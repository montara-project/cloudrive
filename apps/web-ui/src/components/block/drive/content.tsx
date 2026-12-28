import { toastAxiosError } from '@cloudrive/shared/lib'
import { BusyLabel, Button } from '@cloudrive/shared/ui'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@cloudrive/shared/ui'
import { IconFolder, IconX } from '@tabler/icons-react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import type { DriveEntry, FailedAccount } from '@/lib/api/services/types/s3'

import { listingLabels } from '@/components/layout/account-labels'
import { accountName as cleanName } from '@/components/layout/account-name'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'
import { childrenQuery701 } from '@/lib/api/queries/files701'
import { entryKey } from '@/lib/api/services/types/s3'

import { DriveMenu, DriveToolbar, useDriveActions } from './drive-actions'
import { DriveQuota } from './drive-destination'
import { collapseGoogleCopies, matchingEntries, splitPoolEntries } from './drive-display'
import { DriveFilters, useDriveFilters, writeAccount } from './drive-filters'
import { groupEntries } from './drive-group'
import { DriveNavigation } from './drive-navigation'
import { DriveViewToggle, useDriveDisplay } from './drive-view-toggle'
import { DriveEntries, DriveRowsSkeleton } from './drive-views'
import { Files701Toolbar, uniqueEntries701 } from './files701'
import { Transfer702 } from './transfer702'
import { useVirtualDrives, VirtualDrivesSection } from './virtual-drives'

export default function DriveContent() {
  const { wsId } = useWorkspaceContext()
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
  const [selection, setSelection] = useState({ context, ids: new Set<string>() })
  if (selection.context !== context) setSelection({ context, ids: new Set() })
  const checked = selection.context === context ? selection.ids : new Set<string>()
  const select = (id: string) => setSelection({ context, ids: new Set(id ? [id] : []) })
  const clearSelection = () => select('')
  const toggle = (id: string) => {
    const ids = new Set(checked)
    if (!ids.delete(id)) ids.add(id)
    setSelection({ context, ids })
  }
  const selected = checked.size === 1 ? [...checked][0] : ''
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
  const filtered = matchingEntries(entries, type, time, sort)
  const selectedEntries = filtered.filter((e) => checked.has(entryKey(e, actions.prefix)))
  const current = filtered.find((entry) => entryKey(entry, actions.prefix) === selected)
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
  const props = {
    actions,
    entries: filtered,
    groups: groupEntries(filtered, group),
    groupByAccount: group === 'account',
    starredSet,
    onOpenFolder: openFolder,
    onToggleStar: toggleEntry,
    starBusy: star.isPending,
  }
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
  return (
    <div className="relative min-h-0 min-w-0 flex-1">
      <div className="@container/toolbar absolute inset-0 flex flex-col overflow-y-auto text-sm">
        <DriveNavigation
          key={wsId}
          filters={filters}
          name={accountName(account)}
          brand={actions.byAccount.get(account)?.brand}
          slug={actions.byAccount.get(account)?.slug ?? entries[0]?.provider_slug}
          segments={segments}
          folderIds={children.data?.pages[0].metadata.ids ?? undefined}
        />
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-1 border-t [&_button_svg]:max-w-[20px] [&_button_svg]:max-h-[20px] py-[8px]">
          <div className="flex flex-wrap items-center gap-1">
            <DriveToolbar
              key={wsId}
              actions={actions}
              queueHost={queueHost}
              filter={writeAccount(filters[0])}
              context={context}
            />
            <Transfer702
              key={context}
              wsId={wsId}
              prefix={prefix}
              entries={selectedEntries}
              clearSelection={clearSelection}
            />
            <Files701Toolbar
              files={actions.files}
              entries={selectedEntries}
              account={writeAccount(filters[0])}
              folder={{ id: folderId, prefix }}
              clearSelection={clearSelection}
              editable={actions.targets.map((t) => t.id)}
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
                            current.account_id,
                            current.provider_slug === 'google_drive' ? current.id : undefined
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
          <div className="flex flex-wrap items-center">
            <DriveFilters
              filters={filters}
              readable={actions.readable}
              sort={sort}
              changeSort={changeSort}
            />
            <DriveViewToggle view={view} setView={setView} />
          </div>
        </div>
        <div
          key={context}
          className="@container min-h-[min(27dvh,120px)] flex-1 scroll-pt-10 overflow-y-auto overscroll-contain"
        >
          {showDrives && (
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
          )}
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
                    { account: id, folderId: null, prefix: null, q: null, type: null, time: null },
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
            ) : (
              <DriveEntries
                {...props}
                grid={view === 'grid'}
                showAccount={!account && group !== 'account'}
                checked={checked}
                toggle={toggle}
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
            className="flex shrink-0 max-h-[min(24dvh,6rem)] flex-wrap items-center gap-2 overflow-y-auto border-t py-2 text-xs text-muted-foreground"
            role="status"
          >
            {selectedEntries.length > 0 && (
              <button className="flex items-center gap-1 text-primary" onClick={() => select('')}>
                {selectedEntries.length} selected <IconX className="size-3" />
              </button>
            )}
            {filtered.length > 0 && actions.targets.length > 0 && (
              <button
                className="underline"
                onClick={() =>
                  setSelection({
                    context,
                    ids: new Set(
                      filtered
                        .filter((e) => !e.unlinked && (!e.read_only || e.shortcut))
                        .map((e) => entryKey(e, actions.prefix))
                    ),
                  })
                }
              >
                Select loaded
              </button>
            )}
            {filtered.length}{' '}
            {!searching
              ? ' of ' + ((pages[0].metadata.total ?? named.length) - named.length + entries.length)
              : ' results'}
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
                  {query.isFetchingNextPage ? <BusyLabel>Loading…</BusyLabel> : 'Load more'}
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
