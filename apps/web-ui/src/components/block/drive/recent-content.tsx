import { hrefToLocation } from '@cloudrive/shared/lib'
import { Button } from '@cloudrive/shared/ui'
import {
  IconAlertTriangle,
  IconDatabase,
  IconPlus,
  IconRefresh,
  IconReload,
} from '@tabler/icons-react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useEffect, useMemo, useState } from 'react'

import illustration from '@/assets/recent.png'
import { PageEmpty } from '@/components/block/common/page-status'
import { listingLabels } from '@/components/layout/account-labels'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'

import { plural } from '../dashboard/dashboard-model'
import { formatRelTime } from '../settings/s3-parts'
import { ConnectionDialog } from '../storage/connection-dialog'
import { useDriveActions } from './drive-actions'
import { useDriveFileHref } from './drive-file-list'
import { DrivePagination } from './drive-pagination'
import { DriveRowsSkeleton } from './drive-views'
import {
  initialFilters,
  recentCutoff,
  recentEntry,
  recentMatches,
  type RecentFilters,
} from './recent-display'
import { RecentResults } from './recent-results'
import { RecentToolbar } from './recent-toolbar'

const title = (
  <h1 className="text-[28px] leading-10 font-black tracking-tight max-sm:text-2xl">Recent</h1>
)

export default function RecentContent() {
  const { wsId } = useWorkspaceContext()
  return (
    <div className="@container flex min-w-0 flex-1 flex-col gap-3 font-nunito text-sm text-[#14243C] [--muted-foreground:#465f7c] [--primary:#0078d4] dark:text-foreground dark:[--muted-foreground:#d1dbea] dark:[--primary:#9addff] lg:mx-6 lg:mt-1">
      {wsId ? (
        <RecentPage key={wsId} wsId={wsId} />
      ) : (
        <>
          {title}
          <PageEmpty message="Pick a workspace in the sidebar to see its recent files." />
        </>
      )}
    </div>
  )
}

function FirstConnection({ wsId }: { wsId: string }) {
  const href = useDriveFileHref()
  return (
    <>
      <div className="border-b pb-3">{title}</div>
      <div className="flex flex-1 flex-col items-center justify-center gap-3 py-6 text-center lg:pb-[13vh]">
        <img
          src={illustration}
          alt=""
          width={295}
          height={204}
          className="max-h-[22vh] object-contain dark:invert dark:hue-rotate-180 dark:mix-blend-screen"
        />
        <h2 className="text-[26px] font-black leading-tight tracking-tight">No recent files yet</h2>
        <p className="max-w-[460px] text-base text-muted-foreground">
          Connect Google Drive or map an S3 bucket to see your most recently modified files here.
        </p>
        <div className="mt-3 flex flex-wrap justify-center gap-3">
          <ConnectionDialog wsId={wsId}>
            <Button className="h-11 rounded-full bg-[#0078D4] px-5 font-extrabold text-white hover:bg-[#0069BF]">
              <IconPlus />
              Connect Google Drive
            </Button>
          </ConnectionDialog>
          <Button
            asChild
            variant="outline"
            className="h-11 rounded-full border-border px-5 font-bold shadow-none"
          >
            <Link {...hrefToLocation(href())}>
              <IconDatabase />
              Map S3 bucket
            </Link>
          </Button>
        </div>
      </div>
    </>
  )
}

function RecentPage({ wsId }: { wsId: string }) {
  const actions = useDriveActions(wsId)
  const [filters, setFilters] = useState(initialFilters)
  const [view, setView] = useState('list')
  const [page, setPage] = useState(0)
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const clock = setInterval(() => setNow(new Date()), 60000)
    return () => clearInterval(clock)
  }, [])
  const query = useInfiniteQuery(queries.s3.buckets.recentFiles(wsId))
  const { fetchNextPage, hasNextPage, isFetching, isError } = query
  const mappings = useQuery({
    ...queries.s3.buckets.list(wsId, { limit: 100 }),
    enabled: hasNextPage,
  })
  const pages = query.data?.pages ?? []
  const files = useMemo(
    () => query.data?.pages.flatMap((p) => p.data.map(recentEntry)) ?? [],
    [query.data]
  )
  const names = listingLabels(
    actions.names,
    files
      .filter((f) => !f.bucket)
      .flatMap((f) =>
        f.uploader_account_id
          ? [f, { ...f, account_id: f.uploader_account_id, account_name: f.uploader_name ?? '' }]
          : [f]
      )
  )
  const sources = new Map<string, string>()
  for (const account of actions.readable) {
    if (account.kind === 'google') sources.set('account:' + account.id, account.name)
  }
  for (const bucket of mappings.data?.data ?? []) {
    if (
      bucket.storage_account_id &&
      actions.byAccount.get(bucket.storage_account_id)?.kind !== 'google'
    )
      sources.set('bucket:' + bucket.name, bucket.name)
  }
  const labeled = files.map((file) => {
    const name = file.bucket || names.get(file.account_id) || file.account_name
    const uploader = file.uploader_account_id && names.get(file.uploader_account_id)
    sources.set(file.sourceKey, uploader || name)
    return { ...file, account_name: name, uploader_name: uploader || undefined }
  })
  const matches = recentMatches(labeled, filters, now)
  const searching = !!filters.search.trim()
  const filtered = !!(searching || filters.type || filters.source || filters.time)
  const grid = view === 'grid'
  const pageSize = grid ? 9 : 14
  const scanning = filtered || filters.order === 'asc'
  const cutoff = recentCutoff(filters.time, now)
  const last = files.at(-1)
  const more =
    hasNextPage &&
    (!cutoff || !last || new Date(last.last_modified) >= cutoff) &&
    (scanning || (page + 1) * pageSize > files.length)
  useEffect(() => {
    if (!more || isFetching || isError) return
    const timer = setTimeout(() => void fetchNextPage(), searching && pages.length === 1 ? 250 : 0)
    return () => clearTimeout(timer)
  }, [more, fetchNextPage, isFetching, isError, searching, filters.search, pages.length])
  const total =
    filtered || !hasNextPage ? matches.length : (pages.at(-1)?.metadata.total ?? matches.length)
  const current = Math.max(0, Math.min(page, Math.ceil(total / pageSize) - 1))
  const start = current * pageSize
  const end = Math.min(start + pageSize, matches.length)
  const visible = matches.slice(start, end)
  const failures = (key: string) => Math.max(0, ...pages.map((p) => Number(p.metadata[key] ?? 0)))
  const buckets = failures('failed_buckets')
  const accounts = failures('failed_accounts')
  const failed = [buckets && plural(buckets, 'bucket'), accounts && plural(accounts, 'account')]
    .filter(Boolean)
    .join(' and ')
  const partial = failures('partial_accounts') || failures('partial_buckets')
  const warning = !!(failed || partial || isError)
  function change(patch: Partial<RecentFilters>) {
    setFilters({ ...filters, ...patch })
    setPage(0)
    if (patch.type === 'media') setView('grid')
  }
  function refresh() {
    if (query.isFetchNextPageError) void fetchNextPage()
    else void query.refetch()
  }

  if (
    query.isSuccess &&
    !warning &&
    !files.length &&
    actions.accountsLoaded &&
    !actions.accounts.length
  )
    return <FirstConnection wsId={wsId} />

  return (
    <>
      <header className="flex min-h-10 items-center gap-3">
        {title}
        <span className="ml-auto text-[13px] text-muted-foreground" role="status">
          <span className="@max-[25rem]:sr-only">
            {isFetching
              ? more
                ? 'Loading more files…'
                : 'Refreshing…'
              : !!query.dataUpdatedAt &&
                (warning ? 'Last checked ' : 'Updated ') +
                  formatRelTime(new Date(query.dataUpdatedAt).toISOString())}
          </span>
        </span>
        <Button
          variant="outline"
          className="h-[38px] rounded-[10px] border-border px-3 shadow-none font-bold max-md:h-11"
          onClick={refresh}
          disabled={isFetching}
        >
          <IconRefresh className={isFetching ? 'motion-safe:animate-spin' : ''} />
          Refresh
        </Button>
      </header>
      <RecentToolbar
        filters={filters}
        sources={sources}
        change={change}
        view={view}
        setView={(value) => {
          setView(value)
          setPage(0)
        }}
      />
      {warning && (
        <div
          role="alert"
          className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1.5 rounded-[10px] border border-orange-200 bg-orange-50 px-4 py-2 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100"
        >
          <IconAlertTriangle className="size-[18px]" />
          <strong>
            {isError && !files.length
              ? 'Could not load recent files'
              : 'Some results may be missing'}
          </strong>
          <span>
            {isError
              ? 'Try again to refresh the list.'
              : failed
                ? 'Cloudrive couldn’t read ' + failed + '.'
                : 'Some sources returned only part of their files.'}
          </span>
          <Button
            variant="outline"
            size="sm"
            className="ml-auto rounded-lg border-orange-200 font-bold max-md:h-11 dark:border-amber-800"
            onClick={refresh}
            disabled={isFetching}
          >
            <IconReload />
            Retry
          </Button>
        </div>
      )}
      {(searching || (filtered && !matches.length)) && (
        <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
          <strong role="status">
            {plural(matches.length, 'matching file')}
            {more ? ' so far' : ''}
          </strong>
          <Button
            variant="ghost"
            size="sm"
            className="px-0 text-primary max-md:h-11"
            onClick={() => change(initialFilters)}
          >
            Clear search and filters
          </Button>
        </div>
      )}
      {query.isLoading || (!visible.length && more && !isError) ? (
        <DriveRowsSkeleton />
      ) : visible.length ? (
        <RecentResults
          files={visible}
          actions={actions}
          grid={grid}
          now={now}
          filters={filters}
          reverse={() => change({ order: filters.order === 'asc' ? 'desc' : 'asc' })}
        >
          {total > pageSize && (
            <DrivePagination
              page={current}
              start={start}
              end={end}
              count={total}
              total={total}
              searching={searching}
              label="files"
              pageSize={pageSize}
              account=""
              go={setPage}
              loading={isFetching}
              busy={isFetching}
            />
          )}
        </RecentResults>
      ) : (
        !isError && (
          <div className="border-t">
            <PageEmpty
              message={
                filtered
                  ? 'No files match your search and filters.'
                  : warning
                    ? 'No files available from the responding sources.'
                    : 'No recent files yet.'
              }
            />
          </div>
        )
      )}
    </>
  )
}
