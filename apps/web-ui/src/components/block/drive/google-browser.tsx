import { hrefToLocation } from '@cloudrive/shared/lib'
import {
  Spinner,
  BusyLabel,
  Button,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@cloudrive/shared/ui'
import { IconLock, IconRefresh } from '@tabler/icons-react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useQueryState } from 'nuqs'
import { useState, useEffect, type ReactNode } from 'react'

import { PageEmpty, PageError } from '@/components/block/common/page-status'
import { AccountIdentity } from '@/components/layout/account-identity'
import { accountName } from '@/components/layout/account-name'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'
import { entryKey } from '@/lib/api/services/types/s3'

import { AccessButton703 } from './access703'
import { useDriveActions } from './drive-actions'
import { matchingEntries, visibleFilePaths } from './drive-display'
import { DriveFilters, useDriveFilters } from './drive-filters'
import { groupEntries } from './drive-group'
import { DriveHistory, DriveNavigation } from './drive-navigation'
import { DrivePreview } from './drive-preview'
import { DriveViewToggle, useDriveDisplay } from './drive-view-toggle'
import { DriveEntries, DriveRowsSkeleton } from './drive-views'
import { googleAccountLabel } from './google-account-label'
import { readHref } from './google-read-link'

function GoogleAccountInfo({ short, suffix, full }: ReturnType<typeof googleAccountLabel>) {
  const [open, setOpen] = useState(false)
  const [hovered, setHovered] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip open={!open && hovered} onOpenChange={setHovered}>
        <TooltipTrigger asChild>
          <PopoverTrigger
            aria-label={'Google Drive · ' + full}
            className="flex h-7 min-w-0 max-w-56 items-center gap-1.5 text-xs font-medium hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          >
            <AccountIdentity slug="google_drive" name={[short, suffix].filter(Boolean).join(' ')} />
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent
          sideOffset={6}
          collisionPadding={8}
          className="max-w-[min(22rem,90vw)] wrap-anywhere"
        >
          {full}
        </TooltipContent>
      </Tooltip>
      <PopoverContent
        aria-label="Google Drive account"
        collisionPadding={8}
        className="w-fit max-w-[min(22rem,90vw)] p-3 text-sm wrap-anywhere"
      >
        {full}
      </PopoverContent>
    </Popover>
  )
}

export function GoogleBrowser({ children }: { children: ReactNode }) {
  const [trail] = useQueryState('googlePath')
  const [account] = useQueryState('account')
  const [origin] = useQueryState('fromShared')
  const { wsId } = useWorkspaceContext()
  return (
    <DriveHistory key={wsId}>
      {trail ? (
        <ReadFolder
          key={JSON.stringify([account, origin])}
          trail={trail}
          account={account ?? ''}
          shared={origin === '1'}
        />
      ) : (
        children
      )}
    </DriveHistory>
  )
}

function ReadFolder({
  trail,
  account,
  shared,
}: {
  trail: string
  account: string
  shared: boolean
}) {
  const { orgId, wsId } = useWorkspaceContext()
  const navigate = useNavigate()
  const actions = useDriveActions(wsId)
  const { run, names } = actions
  const editable = actions.targets.some((t) => t.id === account && t.kind === 'google')
  const filters = useDriveFilters()
  const [{ q, type, time, group }, set] = filters
  const { sort, changeSort, view, setView } = useDriveDisplay()
  const [selection, select] = useState({ trail, key: '' })
  const [siblings, setSiblings] = useState<string[]>([])
  useEffect(() => {
    const prevent = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault()
    }
    window.addEventListener('drop', prevent)
    window.addEventListener('dragover', prevent)
    return () => {
      window.removeEventListener('drop', prevent)
      window.removeEventListener('dragover', prevent)
    }
  }, [])
  const query = useInfiniteQuery({
    ...queries.drive.metadata(wsId, account, 'browse', trail),
    gcTime: 0,
    refetchOnMount: 'always',
  })
  const pages = query.data?.pages ?? []
  const meta = pages[0]?.metadata
  const crumbs = Array.isArray(meta?.breadcrumbs) ? (meta.breadcrumbs as string[]) : []
  const ids = trail.split('.')
  const location = (path: string) => hrefToLocation(readHref(orgId, wsId, account, path, shared))
  async function openPath(path: string) {
    // Let nuqs finish any queued filter edits on the current history entry first.
    await set({})
    await navigate(location(path))
  }
  const parent = location(ids.slice(0, -1).join('.'))
  const target = meta?.file ? pages[0]?.data[0] : undefined
  const entries = pages.flatMap((page) => page.data)
  const failed =
    query.isError ||
    !account ||
    !wsId ||
    (meta?.file && (!target?.id || target.account_id !== account))
  const label =
    names.get(account) ??
    (accountName(!failed ? entries[0]?.account_name : undefined, undefined, 'google_drive') ||
      'Account')
  const file = target ? { ...target, account_name: label } : undefined
  const term = q.trim().toLocaleLowerCase()
  const filtered = matchingEntries(
    entries
      .map((e) => ({ ...e, account_name: label }))
      .filter((e) => e.name.toLocaleLowerCase().includes(term)),
    type,
    time,
    sort
  )
  const groups = groupEntries(filtered, group)
  const selected =
    selection.trail === trail && !target
      ? filtered.find((e) => entryKey(e, actions.prefix) === selection.key)
      : undefined
  // Only retain the visible paths. A shortcut's resolved ID may differ from its path ID.
  const index = siblings.indexOf(trail)
  const navigation =
    index < 0
      ? undefined
      : {
          index,
          total: siblings.length,
          move(by: -1 | 1) {
            const next = siblings[index + by]
            if (next) void navigate({ ...location(next), replace: true })
          },
        }
  const listingNotes = (
    <>
      {term && (
        <p className="pb-2 text-muted-foreground">
          Searching loaded items in this folder.{' '}
          <button className="underline" onClick={() => void set({ q: null })}>
            Clear search
          </button>
        </p>
      )}
      {pages.some((p) => p.metadata.partial) && (
        <p role="alert">Google returned incomplete results.</p>
      )}
    </>
  )
  return (
    <section className="relative min-h-0 min-w-0 flex-1">
      <div className="scrollbar-seamless @container/toolbar absolute inset-0 flex flex-col overflow-y-auto text-sm">
        <DriveNavigation
          key={trail}
          filters={filters}
          name={label}
          segments={failed ? [] : crumbs}
          browse={{
            depth: ids.length,
            root: shared ? 'Shared with me' : 'All Files',
            disableSearch: !!failed || !!target,
            navigate: (depth) => void openPath(ids.slice(0, depth).join('.')),
          }}
        />
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-1 border-t [&_button_svg]:max-w-[20px] [&_button_svg]:max-h-[20px] py-2">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 max-sm:basis-full">
            {editable && !failed && meta && ids.at(-1) ? (
              <AccessButton703 key={trail} wsId={wsId} account={account} id={ids.at(-1)!} />
            ) : (
              <span className="flex h-7 shrink-0 items-center gap-1.5 rounded-md bg-muted px-2 text-xs font-medium">
                <IconLock className="size-3.5" aria-hidden />
                Read only
              </span>
            )}
            {editable && !failed && selected?.id && (
              <AccessButton703
                key={selected.id}
                label="Selected item access"
                wsId={wsId}
                account={account}
                id={selected.id}
              />
            )}
            <GoogleAccountInfo {...googleAccountLabel(actions.accounts, account, label)} />
            <Button
              variant="ghost"
              size="icon"
              className="size-7 shrink-0"
              title="Refresh"
              aria-label="Refresh"
              disabled={query.isFetching || !wsId || !account}
              onClick={() => void query.refetch()}
            >
              {query.isRefetching ? <Spinner /> : <IconRefresh />}
            </Button>
          </div>
          {!failed && !target && (
            <div className="flex flex-wrap items-center">
              <DriveFilters
                filters={filters}
                readable={actions.readable}
                sort={sort}
                changeSort={changeSort}
              />
              <DriveViewToggle view={view} setView={setView} />
            </div>
          )}
        </div>
        <div
          key={navigation ? 'preview' : JSON.stringify([trail, q, type, time])}
          className="@container flex min-h-[min(27dvh,120px)] flex-1 flex-col overflow-hidden"
        >
          {failed ? (
            <PageError
              message="Cannot open this item. It may have moved, access may have changed, or the shortcut is invalid."
              size="section"
            />
          ) : file || (navigation && query.isPending) ? (
            <div className="scrollbar-seamless min-h-0 flex-1 overflow-y-auto overscroll-contain">
              <DrivePreview
                wsId={wsId}
                entry={file}
                targets={actions.targets}
                pendingAction={actions.pendingAction}
                entries={[]}
                prefix=""
                readPath={trail}
                close={() => void navigate({ ...parent, replace: true })}
                run={run}
                {...{ navigation }}
              />
            </div>
          ) : query.isLoading ? (
            <div className="scrollbar-seamless min-h-0 flex-1 overflow-y-auto overscroll-contain">
              <DriveRowsSkeleton grid={view === 'grid'} />
            </div>
          ) : !filtered.length ? (
            <>
              {listingNotes}
              <div className="scrollbar-seamless flex min-h-0 flex-1 flex-col overflow-y-auto">
                <PageEmpty
                  message={
                    entries.length || query.hasNextPage || pages.some((p) => p.metadata.partial)
                      ? 'No matching entries on loaded pages.'
                      : 'This folder is empty.'
                  }
                  size="section"
                />
              </div>
            </>
          ) : (
            <DriveEntries
              actions={actions}
              entries={filtered}
              groups={groups}
              groupByAccount={group === 'account'}
              grid={view === 'grid'}
              showAccount={false}
              selected={selection.trail === trail ? selection.key : ''}
              select={(key) => select({ trail, key })}
              sort={sort}
              changeSort={changeSort}
              openReadEntry={(entry) => {
                if (!entry.id) return
                setSiblings(entry.type === 'folder' ? [] : visibleFilePaths(groups, trail))
                void openPath(trail + '.' + entry.id)
              }}
            >
              {listingNotes}
            </DriveEntries>
          )}
        </div>
        {!failed && !target && pages.length > 0 && (
          <div
            role="status"
            className="scrollbar-seamless flex shrink-0 max-h-[min(24dvh,6rem)] flex-wrap items-center gap-2 overflow-y-auto border-t py-2 text-xs text-muted-foreground"
          >
            {filtered.length} of {entries.length} loaded items
            {query.hasNextPage && (
              <>
                <Button
                  variant="outline"
                  disabled={query.isFetching}
                  onClick={() => void query.fetchNextPage()}
                >
                  {query.isFetchingNextPage ? <BusyLabel>Loading…</BusyLabel> : 'Load more'}
                </Button>
                <span>Search, filters, grouping and sorting apply to loaded items.</span>
              </>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
