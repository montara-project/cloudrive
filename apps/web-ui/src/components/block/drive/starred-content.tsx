import { hrefToLocation } from '@cloudrive/shared/lib'
import { Button, Tabs, TabsList, TabsTrigger, TabsContent } from '@cloudrive/shared/ui'
import {
  IconDeviceDesktop,
  IconFolderOpen,
  IconInfoCircle,
  IconRefresh,
  IconUsers,
  IconSearch,
} from '@tabler/icons-react'
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useEffect, useState } from 'react'

import googleDrive from '@/assets/googleDrive.svg'
import illustration from '@/assets/starred.png'
import { PageEmpty } from '@/components/block/common/page-status'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'
import { entryKey } from '@/lib/api/services/types/s3'

import type { RecentEntry, RecentFilters } from './recent-display'

import { formatRelTime } from '../settings/s3-parts'
import { useDriveActions } from './drive-actions'
import { DrivePagination } from './drive-pagination'
import { DriveRowsSkeleton } from './drive-views'
import { useGoogleAccounts } from './google-accounts'
import { initialFilters } from './recent-display'
import { RecentResults } from './recent-results'
import { RecentToolbar } from './recent-toolbar'
import { BookmarkUndo, StarredFolder, useBookmarkActions } from './starred-actions'
import { bookmark, starredItems } from './starred-display'
import { starredFolders, starredId } from './starred-store'

const title = (
  <h1 className="text-[28px] leading-10 font-black tracking-tight max-sm:text-2xl">Starred</h1>
)
const defaults = { ...initialFilters, group: 'none' }

export default function StarredContent() {
  const { wsId } = useWorkspaceContext()
  if (!wsId)
    return (
      <>
        {title}
        <PageEmpty message="Pick a workspace in the sidebar to see its starred items." />
      </>
    )
  return <StarredPage key={wsId} wsId={wsId} />
}

function StarredPage({ wsId }: { wsId: string }) {
  const [tab, setTab] = useState('google')
  const device = tab === 'device'
  const client = useQueryClient()
  const actions = useDriveActions(wsId)
  const google = useGoogleAccounts(wsId)
  const stars = useQuery(
    queries.drive.starred(wsId, device ? [] : google.accounts.map((a) => a.id))
  )
  const ids = new Set(actions.local.ids)
  const folders = device ? starredFolders(actions.local.ids) : []
  const listings = useQueries({
    queries: folders.map(({ account, prefix }) =>
      queries.s3.buckets.starredFolder(wsId, account, prefix)
    ),
  })
  const entries = device
    ? listings.flatMap((listing, i) => {
        const { prefix } = folders[i]
        return (listing.data ?? [])
          .filter((entry) => ids.has(starredId(entry.account_id, entry.name, prefix, entry.type)))
          .map((entry) => ({ ...entry, prefix }))
      })
    : (stars.data?.entries ?? [])
  const data = entries.map((entry) => bookmark(entry, actions.names))
  const partial = device
    ? listings.some((q) => q.isError)
    : google.failed || stars.isError || stars.data?.partial
  const loading = device ? listings.some((q) => q.isLoading) : google.loading || stars.isLoading
  const busy = device ? listings.some((q) => q.isFetching) : google.loading || stars.isFetching
  const [checked, setChecked] = useState(Date.now)
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const clock = setInterval(() => setNow(new Date()), 60000)
    return () => clearInterval(clock)
  }, [])
  const updated = device
    ? Math.max(0, ...listings.map((q) => q.dataUpdatedAt))
    : stars.dataUpdatedAt
  function refresh() {
    setChecked(Date.now())
    if (device) {
      for (const listing of listings) void listing.refetch()
    } else if (google.failed || !google.accounts.length) {
      void client.invalidateQueries(queries.storageAccounts.all(wsId))
      if (google.failed)
        void client.invalidateQueries(queries.providers.list({ offset: 0, limit: 100 }))
    } else void stars.refetch()
  }
  const NoteIcon = device ? IconDeviceDesktop : IconUsers
  const tabStyle = 'h-[46px] text-[15px] font-extrabold @max-[22rem]:text-sm'
  return (
    <Tabs
      value={tab}
      onValueChange={setTab}
      className="@container flex min-w-0 flex-1 flex-col gap-3 font-nunito text-sm text-[#14243C] [--muted-foreground:#465f7c] [--primary:#0078d4] dark:text-foreground dark:[--muted-foreground:#d1dbea] dark:[--primary:#9addff] lg:mx-6 lg:mt-1"
    >
      <header className="flex min-h-10 items-center gap-3">
        {title}
        <span role="status" className="ml-auto text-[13px] text-muted-foreground">
          <span className="@max-[25rem]:sr-only">
            {busy
              ? 'Refreshing…'
              : (partial ? 'Last checked ' : 'Updated ') +
                formatRelTime(new Date(updated || checked).toISOString())}
          </span>
        </span>
        <Button
          variant="outline"
          className="h-[38px] rounded-[10px] border-border px-3 font-bold shadow-none max-md:h-11"
          disabled={busy}
          onClick={refresh}
        >
          <IconRefresh className={busy ? 'motion-safe:animate-spin' : ''} />
          Refresh
        </Button>
      </header>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b @max-[48rem]:pb-2">
        <TabsList variant="line" className="gap-[30px] border-0 @max-[22rem]:gap-4">
          <TabsTrigger value="google" className={tabStyle}>
            <img alt="" src={googleDrive} className="size-[18px]" />
            Google Drive
          </TabsTrigger>
          <TabsTrigger value="device" className={tabStyle}>
            <IconDeviceDesktop />
            On this device
          </TabsTrigger>
        </TabsList>
        <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
          <NoteIcon className="size-4 shrink-0" />
          {device
            ? 'These bookmarks are saved only on this device.'
            : 'Google stars are visible to everyone using the connected account.'}
        </p>
      </div>
      <TabsContent key={tab} value={tab} className="mt-0 flex min-w-0 flex-1 flex-col gap-3">
        {partial && (
          <p
            role="alert"
            className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100"
          >
            {device
              ? 'Some starred folders could not be read.'
              : 'Some Google stars could not be verified.'}{' '}
            Refresh to try again.
          </p>
        )}
        <StarredItems
          actions={actions}
          device={device}
          data={data}
          loading={loading}
          unavailable={!!partial || (device && ids.size > 0)}
          now={now}
        />
      </TabsContent>
    </Tabs>
  )
}

function StarredItems({
  actions,
  device,
  data,
  loading,
  unavailable,
  now,
}: {
  actions: ReturnType<typeof useDriveActions>
  device: boolean
  data: RecentEntry[]
  loading: boolean
  unavailable: boolean
  now: Date
}) {
  const { orgId, wsId } = useWorkspaceContext()
  const bookmarks = useBookmarkActions(actions, device)
  const [filters, setFilters] = useState(defaults)
  const [view, setView] = useState('list')
  const [page, setPage] = useState(0)
  function change(patch: Partial<RecentFilters>) {
    setFilters({ ...filters, ...patch })
    setPage(0)
  }
  const { files, folders } = starredItems(data, filters, now)
  const grid = view === 'grid'
  const pageSize = grid ? 9 : 11
  const current = Math.max(0, Math.min(page, Math.ceil(files.length / pageSize) - 1))
  const start = current * pageSize
  const end = Math.min(start + pageSize, files.length)
  const older = files.some(bookmarks.older)
  const undo = <BookmarkUndo bookmarks={bookmarks} />
  if (!data.length && loading) return <DriveRowsSkeleton />
  if (!data.length)
    return (
      <>
        {undo}
        {unavailable ? (
          <PageEmpty message="No starred items available." />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 py-6 text-center lg:pb-[120px]">
            <img
              src={illustration}
              width={300}
              height={206}
              alt=""
              className="max-h-[24vh] object-contain dark:invert dark:hue-rotate-180 dark:mix-blend-screen"
            />
            <h2 className="text-[26px] leading-tight font-black tracking-tight">
              {device ? 'No bookmarks on this device' : 'No starred items in Google Drive'}
            </h2>
            <p className="max-w-[420px] text-base text-muted-foreground">
              In My Drive, open the menu next to a file or folder and choose Star to save it here.
            </p>
            <Button
              asChild
              className="mt-3 h-11 rounded-full bg-[#0078D4] px-5 font-extrabold text-white hover:bg-[#0069BF]"
            >
              <Link {...hrefToLocation('/drive?' + new URLSearchParams({ org: orgId, ws: wsId }))}>
                <IconFolderOpen />
                Browse My Drive
              </Link>
            </Button>
          </div>
        )}
      </>
    )
  return (
    <>
      <RecentToolbar
        starred
        filters={filters}
        sources={new Map(data.map((e) => [e.account_id, e.account_name]))}
        change={change}
        view={view}
        setView={(value) => {
          setView(value)
          setPage(0)
        }}
      />
      {folders.length > 0 && (
        <section className="space-y-2.5">
          <h2 className="flex items-center gap-2.5 text-base leading-[26px] font-extrabold">
            Folders{' '}
            <span className="text-[13px] font-bold text-muted-foreground">{folders.length}</span>
          </h2>
          <ul className="grid gap-3.5 @min-[32rem]:grid-cols-2 @min-[50rem]:grid-cols-3 @min-[68rem]:grid-cols-4">
            {folders.map((file) => (
              <StarredFolder key={entryKey(file)} file={file} bookmarks={bookmarks} />
            ))}
          </ul>
        </section>
      )}
      <section className={bookmarks.removed ? 'space-y-1.5 -mt-1.5' : 'space-y-2.5'}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2.5 text-base leading-[26px] font-extrabold">
            Files{' '}
            <span className="text-[13px] font-bold text-muted-foreground">{files.length}</span>
          </h2>
          {undo}
        </div>
        {files.length > 0 ? (
          <RecentResults
            files={files.slice(start, end)}
            actions={actions}
            bookmarks={bookmarks}
            grid={grid}
            now={now}
            filters={filters}
            reverse={() => change({ order: filters.order === 'desc' ? 'asc' : 'desc' })}
          >
            {files.length > pageSize && (
              <DrivePagination
                page={current}
                start={start}
                end={end}
                count={files.length}
                total={files.length}
                searching={false}
                label="files"
                pageSize={pageSize}
                account=""
                go={setPage}
                loading={loading}
                busy={loading}
              />
            )}
            {older && (
              <div className="flex min-h-12 items-center gap-2 rounded-b-2xl border-t bg-muted/60 px-[18px] py-2 text-[13px] text-muted-foreground">
                <IconInfoCircle className="size-4 shrink-0" />
                Older Google bookmarks stay on this device until you remove them in My Drive.
              </div>
            )}
          </RecentResults>
        ) : !folders.length ? (
          <PageEmpty icon={IconSearch} message="No matching bookmarks." size="section">
            <Button variant="ghost" className="text-primary" onClick={() => change(defaults)}>
              Clear search and filters
            </Button>
          </PageEmpty>
        ) : (
          <PageEmpty message="No starred files." size="section" />
        )}
      </section>
    </>
  )
}
