import { Button, Input, BusyLabel } from '@cloudrive/shared/ui'
import {
  IconFolderOpen,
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
import { useContext } from 'react'
import { createPortal } from 'react-dom'

import type { CategoryEntry, CategoryFilters } from '@/lib/api/services/types/s3'

import { AccountIdentity } from '@/components/layout/account-identity'
import { listingLabels } from '@/components/layout/account-labels'
import { IndexingSlot, IndexingStatus } from '@/components/layout/indexing-status'
import PageHeader from '@/components/layout/page-header'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'
import { useCategoryStatus } from '@/lib/api/queries/category-status'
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
      category: parseAsStringLiteral(options),
    },
    { history: 'push' }
  )
  const source = selection.source ?? undefined
  const drive_id = source === 'shared_drive' && selection.drive_id ? selection.drive_id : undefined
  const category = selection.category ?? (source ? undefined : 'gallery')
  const choose = (value: Category | null) => navigate({ category: value })
  const photos = category && Object.hasOwn(gallery, category)
  const docs = category && Object.hasOwn(documents, category)
  const section = photos ? 'gallery' : docs ? 'documents' : category
  const actions = useDriveActions(wsId)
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
  const denied = responseStatus === 401 || responseStatus === 403
  const expired = query.isFetchNextPageError && responseStatus === 400
  const pages = waiting || denied ? [] : (query.data?.pages ?? [])
  const progress = pages.at(-1)?.metadata
  const drives = sharedDrives(progress?.sources)
  useCategoryStatus(wsId, categoryFilters, !!progress?.indexing && !query.isError)
  const slot = useContext(IndexingSlot)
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
  const context = JSON.stringify([wsId, category, source, drive_id, q, accounts, providers])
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
      <PageHeader
        title={<span className="@max-[17rem]:text-xl">Categories</span>}
        description="Browse files by source and type across accounts."
      />
      {!wsId ? (
        <p>Select a workspace to browse files.</p>
      ) : (
        <>
          <nav aria-label="File sources" className="flex flex-wrap gap-1">
            <Button
              size="sm"
              variant={!source ? 'secondary' : 'ghost'}
              aria-pressed={!source}
              onClick={() => void navigate({ source: null, drive_id: null })}
            >
              All sources
            </Button>
            {categorySources.map((key) => (
              <Button
                key={key}
                size="sm"
                variant={source === key ? 'secondary' : 'ghost'}
                aria-pressed={source === key}
                onClick={() => void navigate({ source: key, drive_id: null, category: null })}
              >
                {sourceLabels[key]}
              </Button>
            ))}
          </nav>
          {source === 'shared_drive' && (
            <label className="flex min-w-0 flex-wrap items-center gap-2 text-sm font-medium">
              Shared Drive
              <select
                className="h-9 min-w-0 max-w-full rounded-md border bg-background px-2 text-sm"
                value={drive_id ?? ''}
                onChange={(e) => void navigate({ drive_id: e.target.value || null })}
              >
                <option value="">All shared drives</option>
                {drive_id && !drives.has(drive_id) && (
                  <option value={drive_id}>{progress ? 'Drive unavailable' : 'Loading…'}</option>
                )}
                {[...drives].map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <nav aria-label="Categories" className="flex flex-wrap gap-1">
            {source && (
              <Button
                variant={!category ? 'primary' : 'ghost'}
                aria-pressed={!category}
                onClick={() => void choose(null)}
              >
                All types
              </Button>
            )}
            {sections.map(([key, title, Icon]) => (
              <Button
                key={key}
                variant={section === key ? 'primary' : 'ghost'}
                className="max-w-full @max-[24rem]:px-2"
                aria-pressed={section === key}
                onClick={() => void choose(key as Category)}
              >
                <Icon />
                {title}
              </Button>
            ))}
          </nav>
          <div className="grid min-w-0 grid-cols-1 gap-2 @2xl:grid-cols-[2fr_1fr_1fr]">
            <Input
              type="search"
              aria-label="Filter by name"
              placeholder="Filter by name"
              value={q}
              maxLength={200}
              onChange={(e) => void set({ q: e.target.value })}
            />
            <SourceFilters filters={filters} readable={actions.readable} />
          </div>
          {(photos || docs) && (
            <div role="group" aria-label="File type" className="flex flex-wrap gap-1">
              {Object.entries(photos ? gallery : documents).map(([key, label]) => (
                <Button
                  key={key}
                  size="sm"
                  className="rounded-full @max-[24rem]:px-2"
                  variant={category === key ? 'secondary' : 'outline'}
                  aria-pressed={category === key}
                  onClick={() => void choose(key as Category)}
                >
                  {label}
                </Button>
              ))}
            </div>
          )}
          {slot &&
            createPortal(
              <IndexingStatus
                key={wsId}
                progress={progress}
                filtered={!!(accounts || providers)}
                label={(id) => names.get(id)}
                brand={(id) => actions.byAccount.get(id)?.brand}
              />,
              slot
            )}
          {partial && (
            <p role="alert" className="rounded-lg border p-3 text-sm wrap-anywhere">
              Results may be incomplete. {[...failures].join(', ')}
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
