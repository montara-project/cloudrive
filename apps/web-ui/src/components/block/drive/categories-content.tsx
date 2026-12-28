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
  IconFolderOpen,
  IconSearch,
  IconStack2,
  IconLayoutGrid,
  IconPhoto,
  IconFiles,
  IconMusic,
  IconFileZip,
  IconCode,
  IconFile,
} from '@tabler/icons-react'
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { parseAsString, parseAsStringLiteral, useQueryStates } from 'nuqs'
import { lazy, Suspense, useEffect, useState } from 'react'

import type { CategoryEntry, CategoryFilters } from '@/lib/api/services/types/s3'

import { AccountIdentity } from '@/components/layout/account-identity'
import { listingLabels } from '@/components/layout/account-labels'
import { useMonitoredCategories } from '@/hooks/use-sync-monitor'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'
import { entryKey } from '@/lib/api/services/types/s3'
import {
  categorySources,
  sourceLabels,
  originLabel,
  externalSource,
  googleFileLink,
  sharedDrives,
} from '@/lib/category-sources'

import FileIcon from '../dashboard/file-icon'
import { CategoryLoading } from './category-loading'
import { CategoryThumbnail } from './category-thumbnail'
import { useDriveActions } from './drive-actions'
import { SourceFilters, useDriveFilters } from './drive-filters'
import { uniqueEntries701 } from './files701'
import { PoolBadges, PoolFilter, useVirtualDrives } from './virtual-drives'

const DrivePreview = lazy(() =>
  import('./drive-preview').then(({ DrivePreview }) => ({ default: DrivePreview }))
)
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

const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
function modified(file: CategoryEntry) {
  const value = Date.parse(file.last_modified)
  return Number.isFinite(value) && !file.last_modified.startsWith('0001-') ? value : -Infinity
}
function day(file: CategoryEntry) {
  const value = modified(file)
  return Number.isFinite(value) ? date.format(value) : 'Unknown date'
}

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
  useMonitoredCategories(wsId, categoryFilters, !!progress?.indexing && !query.isError)
  const entries = uniqueEntries701(
    pages.flatMap((p) => p.data),
    ''
  )
  const names = listingLabels(actions.names, entries)
  const files = entries
    .map((e) => ({ ...e, account_name: names.get(e.account_id)! }))
    .sort((a, b) => modified(b) - modified(a))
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
  const [preview, select] = useState<{ context: string; id: string }>()
  const canOpen = (file: CategoryEntry) =>
    actions.byAccount.has(file.account_id) &&
    !externalSource(file) &&
    !file.unlinked &&
    !file.shortcut &&
    !file.read_only &&
    file.type === 'file' &&
    !!file.name.trim() &&
    !/[/\\]|^\.{1,2}$/.test(file.name)
  const available = files.filter(canOpen)
  const current =
    preview?.context === context ? available.find((f) => entryKey(f) === preview.id) : undefined
  function item(file: CategoryEntry) {
    const enabled = canOpen(file)
    const origin = externalSource(file)
    const href = googleFileLink(file)
    const params = new URLSearchParams({
      org: orgId,
      ws: wsId,
      account: file.account_id,
      prefix: file.prefix,
    })
    if (file.prefix && file.parent_id && file.provider_slug === 'google_drive')
      params.set('folderId', file.parent_id)
    const folder = '/' + file.prefix
    return (
      <li
        key={entryKey(file)}
        className={
          photos
            ? 'min-w-0 space-y-1'
            : 'grid min-w-0 items-center gap-1 border-b py-3 last:border-0 @2xl:grid-cols-[2fr_1fr_1fr_auto] @2xl:gap-4'
        }
      >
        <button
          type="button"
          disabled={!enabled}
          aria-label={'Preview ' + file.name}
          onClick={() => select({ context, id: entryKey(file) })}
          className="flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg text-left text-sm font-medium hover:text-primary focus-visible:ring-2 disabled:cursor-default disabled:opacity-60"
        >
          {photos ? (
            <span className="block w-full min-w-0">
              <CategoryThumbnail wsId={wsId} file={file} enabled={enabled} />
              <span title={file.name} className="mt-2 block truncate">
                {file.name}
              </span>
            </span>
          ) : (
            <>
              <FileIcon fileName={file.name} contentType={file.content_type} />
              <span className="wrap-anywhere">{file.name}</span>
            </>
          )}
        </button>
        <div className="min-w-0 text-xs text-muted-foreground">
          <AccountIdentity
            name={file.account_name}
            slug={file.provider_slug}
            brand={actions.byAccount.get(file.account_id)?.brand}
            wrap
          />
          {virtualDrives.visible && <PoolBadges file={file} />}
        </div>
        {origin ? (
          <div className="min-w-0 text-xs wrap-anywhere">
            <p className="text-muted-foreground">
              {originLabel({ ...file, source: origin })} · Read-only
            </p>
            {href && (
              <a
                className="inline-flex items-center gap-1 py-1 font-medium text-primary hover:underline"
                target="_blank"
                rel="noopener noreferrer"
                href={href}
              >
                Buka di Google Drive
              </a>
            )}
          </div>
        ) : enabled ? (
          <a
            href={'/drive?' + params}
            title={'Open folder ' + folder}
            aria-label={'Open folder ' + folder + ' for ' + file.name}
            className="flex min-w-0 items-center gap-1 rounded text-xs text-muted-foreground hover:underline focus-visible:ring-2"
          >
            <IconFolderOpen className="size-4 shrink-0" />
            <span className="truncate">{file.prefix ? folder : 'Root'}</span>
          </a>
        ) : (
          <span className="text-xs wrap-anywhere">{folder}</span>
        )}
        {!photos && <span className="text-xs text-muted-foreground">{day(file)}</span>}
      </li>
    )
  }
  const timeline = new Map<string, CategoryEntry[]>()
  if (photos)
    for (const file of files) {
      const label = day(file)
      if (!timeline.has(label)) timeline.set(label, [])
      timeline.get(label)!.push(file)
    }
  return (
    <div className="@container flex min-w-0 flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight @max-[17rem]:text-xl">Categories</h1>
          <p className="mt-1 text-sm text-muted-foreground">Browse file types across accounts.</p>
        </div>
        {wsId && (
          <div className="flex w-full min-w-0 flex-wrap items-center gap-2 @max-[18rem]:flex-col @max-[18rem]:items-stretch @max-[18rem]:[&>button]:flex-none @min-[46rem]:w-auto">
            <Select
              value={source ?? 'all'}
              onValueChange={(value) => {
                const next = categorySources.find((key) => key === value)
                void navigate({ source: next ?? null, drive_id: null })
              }}
            >
              <SelectTrigger
                aria-label="File source"
                className="h-10 min-w-0 flex-1 gap-2 text-sm @max-[23rem]:gap-1 @max-[23rem]:px-2 @max-[23rem]:text-[0.8125rem] @min-[46rem]:w-48 @min-[46rem]:flex-none"
              >
                <IconStack2 className="size-4 shrink-0 text-muted-foreground @max-[23rem]:hidden" />
                <span className="min-w-0 flex-1 truncate text-left">
                  <SelectValue />
                </span>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All sources</SelectItem>
                {categorySources.map((key) => (
                  <SelectItem key={key} value={key}>
                    {sourceLabels[key]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={section ?? 'all'} onValueChange={choose}>
              <SelectTrigger
                aria-label="File category"
                className="h-10 min-w-0 flex-1 text-sm @max-[23rem]:px-2 @max-[23rem]:text-[0.8125rem] @max-[23rem]:[&_span_svg]:hidden @min-[46rem]:hidden"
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
            {source === 'shared_drive' && (
              <Select
                value={drive_id ?? '*'}
                onValueChange={(value) => void navigate({ drive_id: value === '*' ? null : value })}
              >
                <SelectTrigger
                  aria-label="Shared Drive"
                  className="h-10 w-full min-w-0 text-sm @2xl:flex-1 @min-[46rem]:w-52 @min-[46rem]:flex-none"
                >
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
          </div>
        )}
      </header>
      {!wsId ? (
        <p>Select a workspace to browse files.</p>
      ) : (
        <>
          <nav
            aria-label="Categories"
            className="hidden flex-wrap gap-x-2 border-b @min-[46rem]:flex"
          >
            {tabs.map(([key, title, Icon]) => (
              <button
                type="button"
                key={key}
                aria-pressed={(section ?? 'all') === key}
                className="-mb-px flex cursor-pointer items-center gap-2 border-b-2 border-transparent px-3 py-3 text-sm font-medium text-muted-foreground transition-colors hover:border-border hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring aria-pressed:border-primary aria-pressed:text-primary @max-[50rem]:px-2"
                onClick={() => choose(key)}
              >
                <Icon className="size-4.5" />
                {title}
              </button>
            ))}
          </nav>
          <div className="grid min-w-0 grid-cols-1 gap-2 @min-[18rem]:grid-cols-2 @2xl:grid-cols-[2fr_1fr_1fr] @2xl:has-[>:nth-child(4)]:grid-cols-[2fr_1fr_1fr_1fr]">
            <div className="relative col-span-full @2xl:col-span-1">
              <IconSearch
                aria-hidden
                className="pointer-events-none absolute top-1/2 left-3 size-4.5 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                type="search"
                aria-label="Filter by name"
                placeholder="Filter by name"
                className="pl-10"
                value={q}
                maxLength={200}
                onChange={(e) => void set({ q: e.target.value })}
              />
            </div>
            <SourceFilters filters={filters} readable={actions.readable} />
            <PoolFilter
              drives={virtualDrives}
              value={pool_id}
              change={(id) => void navigate({ pool_id: id })}
            />
          </div>
          {(photos || docs) && (
            <div
              role="group"
              aria-label="File type"
              className="flex max-w-full w-fit flex-wrap gap-1 rounded-xl bg-muted/70 p-1"
            >
              {Object.entries(photos ? gallery : documents).map(([key, label]) => (
                <Button
                  key={key}
                  size="sm"
                  className="rounded-lg px-3 @max-[22rem]:px-2 @max-[22rem]:text-[0.8125rem] text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm"
                  variant="ghost"
                  aria-pressed={category === key}
                  onClick={() => void navigate({ category: key as Category })}
                >
                  {label}
                </Button>
              ))}
            </div>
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
          {photos ? (
            [...timeline].map(([label, items]) => (
              <section key={label}>
                <h2 className="mb-3 text-sm font-semibold">{label}</h2>
                <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,8rem),1fr))] gap-3 @md:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] @md:gap-4">
                  {items.map(item)}
                </ul>
              </section>
            ))
          ) : (
            <ul>{files.map(item)}</ul>
          )}
          <div
            role="status"
            className="flex flex-wrap items-center justify-center gap-2 py-4 text-sm"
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
                  void client.prefetchInfiniteQuery({ ...optionsForFiles, staleTime: 0, pages: 1 })
                }
              />
            )}
          </div>
          {current && (
            <Suspense fallback={<BusyLabel>Opening…</BusyLabel>}>
              <DrivePreview
                entry={current}
                entries={available}
                wsId={wsId}
                byAccount={actions.byAccount}
                prefix=""
                pendingAction={actions.pendingAction}
                close={() => select(undefined)}
                run={actions.run}
              />
            </Suspense>
          )}
        </>
      )}
    </div>
  )
}
