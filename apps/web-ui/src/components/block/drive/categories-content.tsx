import {
  Button,
  Input,
  BusyLabel,
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@cloudrive/shared/ui'
import {
  IconChevronRight,
  IconCircleCheck,
  IconRefresh,
  IconX,
  IconSearch,
  IconLayoutGrid,
  IconPhoto,
  IconFiles,
  IconMusic,
  IconFileZip,
  IconCode,
  IconFile,
} from '@tabler/icons-react'
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { isAxiosError } from 'axios'
import { HardDrive } from 'lucide-react'
import { parseAsString, parseAsStringLiteral, useQueryStates } from 'nuqs'
import { useEffect, useState } from 'react'

import type { CategoryFilters } from '@/lib/api/services/types/s3'

import { PageEmpty } from '@/components/block/common/page-status'
import { listingLabels } from '@/components/layout/account-labels'
import { useMonitoredCategories } from '@/hooks/use-sync-monitor'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'
import { categorySources, sourceSearch, sourceStats, sharedDrives } from '@/lib/category-sources'

import { formatRelTime } from '../settings/s3-parts'
import { CategoryLoading, NoMatches } from './category-loading'
import { CategoryResults } from './category-results'
import { SourcePicker, SourceSummary } from './category-source'
import { useDriveActions } from './drive-actions'
import { sortEntries } from './drive-display'
import { AccountFilter, DriveSort, SourceFilters, useDriveFilters } from './drive-filters'
import { FirstConnection } from './drive-header'
import { DriveViewToggle, useDriveSort } from './drive-view-toggle'
import { uniqueEntries701 } from './files701'
import { PoolFilter, useVirtualDrives } from './virtual-drives'

const sections = [
  ['gallery', 'Gallery', IconPhoto],
  ['documents', 'Documents', IconFiles],
  ['audio', 'Audio', IconMusic],
  ['archive', 'Archives', IconFileZip],
  ['code', 'Code', IconCode],
  ['other', 'Other', IconFile],
] as const
const gallery = { gallery: 'All', image: 'Photos', video: 'Videos' }
const documents = {
  documents: 'All',
  pdf: 'PDF',
  document: 'Docs',
  spreadsheet: 'Sheets',
  presentation: 'Slides',
}
type Category = NonNullable<CategoryFilters['category']>
const options = [
  ...Object.keys(gallery),
  ...Object.keys(documents),
  'audio',
  'archive',
  'code',
  'other',
] as Category[]

export default function CategoriesContent() {
  const { wsId, orgId } = useWorkspaceContext()
  const filters = useDriveFilters()
  const [{ accounts, providers, q }, set] = filters
  const [selection, navigate] = useQueryStates(
    {
      source: parseAsStringLiteral(categorySources),
      drive_id: parseAsString,
      pool_id: parseAsString,
      category: parseAsStringLiteral(options),
    },
    { history: 'push' }
  )
  const source = selection.source ?? undefined
  const drive_id = source === 'shared_drive' && selection.drive_id ? selection.drive_id : undefined
  const pool_id = selection.pool_id || undefined
  const category = selection.category ?? (source || pool_id ? undefined : 'gallery')
  const choose = (value: string) => {
    const match = sections.find(([key]) => key === value)
    void navigate({ category: match?.[0] ?? null })
  }
  const photos = category && Object.hasOwn(gallery, category)
  const docs = category && Object.hasOwn(documents, category)
  const section = photos ? 'gallery' : docs ? 'documents' : category
  const tabs =
    source || pool_id ? [['all', 'All types', IconLayoutGrid] as const, ...sections] : sections
  const actions = useDriveActions(wsId)
  const virtualDrives = useVirtualDrives()
  const term = q.trim()
  const [debounced, debounce] = useState(term)
  useEffect(() => {
    const timer = setTimeout(() => debounce(term), 350)
    return () => clearTimeout(timer)
  }, [term])
  const waiting = debounced !== term
  const client = useQueryClient()
  const categoryFilters = {
    category,
    source,
    drive_id,
    pool_id,
    accounts: accounts || undefined,
    providers: providers || undefined,
    q: term || undefined,
  }
  const optionsForFiles = queries.drive.categories(wsId, categoryFilters)
  const query = useInfiniteQuery({
    ...optionsForFiles,
    enabled: !!wsId && !waiting,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  })
  const responseStatus = isAxiosError(query.error) ? query.error.response?.status : undefined
  const expired = query.isFetchNextPageError && responseStatus === 400
  const poolGone =
    !!pool_id &&
    !expired &&
    (responseStatus === 403 || responseStatus === 404 || (responseStatus === 400 && !query.data))
  const denied = !poolGone && (responseStatus === 401 || responseStatus === 403)
  const pages = waiting || denied || poolGone ? [] : (query.data?.pages ?? [])
  const progress = pages.at(-1)?.metadata
  const drives = sharedDrives(progress?.sources)
  const stats = source ? sourceStats(source, progress?.sources, drive_id) : undefined
  const google = actions.readable.filter((a) => a.kind === 'google')
  const switchSource = (next: typeof selection.source) =>
    void navigate({ source: next, drive_id: null })

  useMonitoredCategories(wsId, categoryFilters, !!progress?.indexing && !query.isError)
  const entries = uniqueEntries701(
    pages.flatMap((p) => p.data),
    ''
  )
  const names = listingLabels(actions.names, entries)
  const { sort, changeSort } = useDriveSort()
  const [views, setViews] = useState<Record<string, string>>({})
  const currentTab = section ?? 'all'
  const view = views[currentTab] ?? (photos ? 'grid' : 'list')
  const files = sortEntries(
    entries.map((e) => ({ ...e, account_name: names.get(e.account_id)! })),
    sort
  )
  const failures = new Set(
    pages.flatMap(
      (p) => p.metadata.failed_accounts?.map((f) => names.get(f.account_id) ?? f.account_name) ?? []
    )
  )
  const partial = failures.size > 0 || pages.some((p) => p.metadata.partial)
  const context = JSON.stringify([
    wsId,
    category,
    source,
    drive_id,
    pool_id,
    q,
    accounts,
    providers,
  ])
  const title = tabs.find(([key]) => key === currentTab)?.[1] ?? 'All types'
  const complete =
    query.isSuccess && !waiting && !partial && !progress?.indexing && !progress?.retryable
  const empty = complete && !files.length && !query.hasNextPage && query.fetchStatus === 'idle'
  const first = empty && actions.accountsLoaded && !actions.accounts.length
  const indexing = progress?.indexing_accounts?.length
  const displayControls = (
    <div className="col-span-full ml-auto flex items-center gap-1 font-bold max-md:[&_button]:size-11 @max-[23rem]:gap-0 @max-[23rem]:[&>div]:ml-0">
      <DriveSort sort={sort} changeSort={changeSort} />
      <DriveViewToggle
        view={view}
        setView={(value) => setViews({ ...views, [currentTab]: value })}
      />
    </div>
  )
  function clearFilters() {
    void set({ q: null, accounts: null, providers: null })
    void navigate({ category: section ?? null, source: null, drive_id: null, pool_id: null })
  }
  return (
    <div className="@container flex min-w-0 flex-1 flex-col gap-3 font-nunito text-sm text-[#14243C] [--muted-foreground:#465f7c] [--primary:#0078d4] dark:text-foreground dark:[--muted-foreground:#d1dbea] dark:[--primary:#9addff] lg:mx-6 lg:mt-1">
      <header className="flex min-h-10 flex-wrap items-center justify-between gap-x-3 gap-y-1">
        {source ? (
          <SourcePicker source={source} change={switchSource} />
        ) : (
          <h1 className="text-[28px] font-black tracking-tight">Categories</h1>
        )}
        {progress?.indexing ? (
          <Link
            to="/settings/sync"
            search={{ org: orgId, ws: wsId }}
            className="flex flex-wrap items-center gap-2 rounded font-bold hover:underline"
          >
            <IconRefresh className="size-4 text-primary" />
            {indexing
              ? 'Indexing ' + indexing + (indexing === 1 ? ' account' : ' accounts')
              : 'Indexing files'}
            <span className="font-normal text-muted-foreground @max-[40rem]:sr-only">
              Some files may be missing.
            </span>
            <IconChevronRight className="size-4 text-muted-foreground" />
          </Link>
        ) : (
          complete &&
          !first &&
          !!progress?.total_accounts &&
          progress.indexed_accounts === progress.total_accounts && (
            <span className="flex items-center gap-2 text-muted-foreground">
              <IconCircleCheck className="size-4 text-emerald-600" />
              {stats?.indexedAt ? 'Indexed ' + formatRelTime(stats.indexedAt) : 'Index up to date'}
            </span>
          )
        )}
      </header>
      {!wsId ? (
        <PageEmpty message="Select a workspace to browse files." />
      ) : (
        <>
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 border-b pb-2 @min-[46rem]:pb-0 max-md:[&>button]:h-11">
            <nav
              aria-label="Categories"
              className="hidden flex-wrap gap-x-4 @min-[46rem]:flex @min-[66rem]:gap-x-8"
            >
              {tabs.map(([key, title, Icon]) => (
                <button
                  type="button"
                  key={key}
                  aria-pressed={(section ?? 'all') === key}
                  className="-mb-px flex cursor-pointer items-center gap-2 border-b-2 border-transparent h-11 text-[15px] font-extrabold text-muted-foreground transition-colors hover:border-border hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring aria-pressed:border-primary aria-pressed:text-primary"
                  onClick={() => choose(key)}
                >
                  <Icon className="size-4.5" />
                  {title}
                </button>
              ))}
            </nav>

            {!first && !source && <SourcePicker change={switchSource} />}
            <Select value={section ?? 'all'} onValueChange={choose}>
              <SelectTrigger
                aria-label="File category"
                className="h-9 min-w-0 flex-1 text-sm @max-[23rem]:px-2 @max-[23rem]:text-[0.8125rem] @max-[23rem]:[&_span_svg]:hidden @min-[46rem]:hidden"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {tabs.map(([key, title, Icon]) => (
                  <SelectItem key={key} value={key}>
                    <span className="flex items-center gap-2">
                      <Icon className="size-4 shrink-0 text-primary" />
                      {title}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {first ? (
            <FirstConnection categories key={wsId} wsId={wsId} />
          ) : (
            <>
              <div
                className={
                  source
                    ? 'grid min-w-0 grid-cols-2 items-center gap-2.5 @min-[32rem]:grid-cols-3 @min-[46rem]:flex @min-[46rem]:flex-wrap [&>button:last-of-type:not(:first-of-type)]:col-span-1'
                    : 'grid min-w-0 grid-cols-2 gap-2.5 @min-[32rem]:grid-cols-3 @min-[32rem]:has-[>:last-child:nth-child(3)]:grid-cols-2 @min-[46rem]:flex'
                }
              >
                <div
                  className={
                    source
                      ? 'relative col-span-full min-w-0 flex-1 @min-[46rem]:basis-52'
                      : 'relative col-span-full min-w-0 flex-1'
                  }
                >
                  <IconSearch
                    aria-hidden
                    className="pointer-events-none absolute top-1/2 left-3 size-4.5 -translate-y-1/2 text-muted-foreground"
                  />
                  <Input
                    type="search"
                    aria-label="Filter by name"
                    placeholder={
                      source
                        ? sourceSearch[source]
                        : 'Search ' + title.toLowerCase() + ' by file name'
                    }
                    className="h-[38px] rounded-[10px] border-border px-10 placeholder-shown:pr-2 @max-[22rem]:placeholder:text-sm shadow-none max-md:h-11 [&::-webkit-search-cancel-button]:hidden"
                    value={q}
                    maxLength={200}
                    onChange={(e) => void set({ q: e.target.value })}
                  />
                  {q && (
                    <Button
                      aria-label="Clear search"
                      size="icon"
                      variant="ghost"
                      className="absolute top-1/2 right-1 -translate-y-1/2 max-md:size-11"
                      onClick={() => void set({ q: null })}
                    >
                      <IconX />
                    </Button>
                  )}
                </div>
                {source === 'shared_drive' && (
                  <Select
                    value={drive_id ?? '*'}
                    onValueChange={(value) =>
                      void navigate({ drive_id: value === '*' ? null : value })
                    }
                  >
                    <SelectTrigger
                      aria-label="Shared Drive"
                      className="col-span-full h-[38px] min-w-0 gap-2 rounded-[10px] border-border font-bold shadow-none max-md:h-11 @min-[32rem]:col-span-1 @min-[46rem]:w-fit @min-[46rem]:max-w-56"
                    >
                      <HardDrive className="size-4 shrink-0" />
                      <span className="min-w-0 truncate">
                        <SelectValue />
                      </span>
                    </SelectTrigger>
                    <SelectContent className="max-w-[min(26rem,90vw)]">
                      <SelectItem value="*">All shared drives</SelectItem>
                      {drive_id && !drives.has(drive_id) && (
                        <SelectItem value={drive_id}>
                          {progress ? 'Drive unavailable' : 'Loading…'}
                        </SelectItem>
                      )}
                      {[...drives].map(([id, name]) => (
                        <SelectItem key={id} value={id}>
                          <span className="wrap-anywhere">{name}</span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
                {source && !providers ? (
                  <AccountFilter inline filters={filters} readable={google} />
                ) : (
                  <SourceFilters inline filters={filters} readable={actions.readable} />
                )}
                <PoolFilter
                  drives={virtualDrives}
                  value={pool_id}
                  change={(id) => void navigate({ pool_id: id })}
                />
                {source && displayControls}
              </div>
              {(!source || photos || docs) && (
                <div className="flex min-h-9 flex-wrap items-center gap-2 @max-[23rem]:gap-1">
                  {(photos || docs) && (
                    <div
                      role="group"
                      aria-label="File type"
                      className="flex max-w-full w-fit flex-wrap gap-1 rounded-xl bg-muted p-[3px]"
                    >
                      {Object.entries(photos ? gallery : documents).map(([key, label]) => (
                        <Button
                          key={key}
                          size="sm"
                          className="h-[30px] rounded-lg px-4 font-bold max-md:h-11 @max-[28rem]:px-2 @max-[22rem]:text-[0.8125rem] text-muted-foreground aria-pressed:bg-background aria-pressed:text-primary aria-pressed:shadow-sm"
                          variant="ghost"
                          aria-pressed={category === key}
                          onClick={() => void navigate({ category: key as Category })}
                        >
                          {label}
                        </Button>
                      ))}
                    </div>
                  )}
                  {!source && displayControls}
                </div>
              )}
              {source && files.length > 0 && (
                <SourceSummary
                  source={source}
                  actions={actions}
                  accounts={accounts}
                  count={files.length}
                  scopeCount={
                    stats?.count || (source === 'shared_drive' ? 0 : progress?.total_accounts) || 0
                  }
                  more={!!query.hasNextPage}
                />
              )}
              {partial && (
                <p role="alert" className="rounded-lg border p-3 text-sm wrap-anywhere">
                  Results may be incomplete. {[...failures].join(', ')}
                </p>
              )}
              {pool_id && progress?.indexing && (
                <p className="text-sm text-muted-foreground">
                  Still indexing. Some files in this virtual drive may not be listed yet.
                </p>
              )}

              {empty ? (
                <NoMatches
                  title={title}
                  docs={!!docs}
                  description={photos ? 'photos or videos' : docs ? 'documents' : 'files'}
                  account={names.get(accounts)}
                  term={term}
                  clearFilters={
                    term || accounts || providers || source || pool_id || category !== section
                      ? clearFilters
                      : undefined
                  }
                  switchSection={() => choose(docs ? 'gallery' : 'documents')}
                />
              ) : (
                <CategoryResults
                  source={source}
                  key={context}
                  files={files}
                  actions={actions}
                  showPools={virtualDrives.visible}
                  grid={view === 'grid'}
                  timeline={!!photos && sort.field === 'modified'}
                  sort={sort}
                  changeSort={changeSort}
                >
                  <div
                    role="status"
                    className="flex flex-wrap items-center justify-center gap-2 py-2.5 text-sm empty:hidden"
                  >
                    {waiting ? (
                      <BusyLabel>Loading files…</BusyLabel>
                    ) : poolGone ? (
                      <>
                        <p>This virtual drive is unavailable or you no longer have access.</p>
                        <Button variant="outline" onClick={() => void navigate({ pool_id: null })}>
                          Show all files
                        </Button>
                      </>
                    ) : (
                      <CategoryLoading
                        key={context}
                        query={query}
                        count={files.length}
                        partial={partial}
                        denied={denied}
                        expired={expired}
                        refresh={() =>
                          void client.prefetchInfiniteQuery({
                            ...optionsForFiles,
                            staleTime: 0,
                            pages: 1,
                          })
                        }
                      />
                    )}
                  </div>
                </CategoryResults>
              )}
            </>
          )}
        </>
      )}
    </div>
  )
}
