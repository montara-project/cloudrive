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
import { parseAsStringLiteral, useQueryState } from 'nuqs'
import { lazy, Suspense, useEffect, useState } from 'react'

import type { CategoryEntry, CategoryFilters } from '@/lib/api/services/types/s3'

import { AccountIdentity } from '@/components/layout/account-identity'
import { listingLabels } from '@/components/layout/account-labels'
import PageHeader from '@/components/layout/page-header'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'
import { useCategoryStatus } from '@/lib/api/queries/category-status'
import { entryKey } from '@/lib/api/services/types/s3'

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
type Category = CategoryFilters['category']
const options = [
  ...Object.keys(gallery),
  ...Object.keys(documents),
  'audio',
  'archive',
  'code',
  'other',
] as Category[]
const clock = new Intl.DateTimeFormat(undefined, { timeStyle: 'medium' })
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
  const [category, choose] = useQueryState(
    'category',
    parseAsStringLiteral(options).withDefault('gallery').withOptions({ history: 'push' })
  )
  const photos = Object.hasOwn(gallery, category)
  const docs = Object.hasOwn(documents, category)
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
    accounts: accounts || undefined,
    providers: providers || undefined,
    q: term || undefined,
  }
  const optionsForFiles = queries.drive.categories(wsId, categoryFilters)
  const query = useInfiniteQuery({
    ...optionsForFiles,
    enabled: !!wsId && !waiting,
  })
  const responseStatus = isAxiosError(query.error) ? query.error.response?.status : undefined
  const denied = responseStatus === 401 || responseStatus === 403
  const expired = query.isFetchNextPageError && responseStatus === 400
  const pages = waiting || denied ? [] : (query.data?.pages ?? [])
  const progress = pages.at(-1)?.metadata
  useCategoryStatus(wsId, categoryFilters, !!progress?.indexing && !query.isError)
  const pending = progress?.indexing_accounts ?? []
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
  const context = JSON.stringify([wsId, category, q, accounts, providers])
  const [preview, select] = useState<{ context: string; id: string }>()
  const canOpen = (file: CategoryEntry) =>
    actions.byAccount.has(file.account_id) &&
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
        {enabled ? (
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
        description="Files across accounts, newest changes first."
      />
      {!wsId ? (
        <p>Select a workspace to browse files.</p>
      ) : (
        <>
          <nav aria-label="Categories" className="flex flex-wrap gap-1">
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
          {progress?.indexing && (
            <section className="rounded-xl border bg-muted/30 p-3 text-sm">
              <p role="status" className="font-medium">
                Syncing files…{' '}
                {progress.indexed_accounts != null &&
                  progress.total_accounts != null &&
                  `${progress.indexed_accounts} of ${progress.total_accounts} accounts indexed.`}
              </p>
              {!!pending.length && (
                <details className="mt-2">
                  <summary className="cursor-pointer text-primary underline-offset-4 hover:underline">
                    View indexing status ({pending.length})
                  </summary>
                  <ul className="mt-2 max-h-56 divide-y overflow-y-auto">
                    {pending.map((a) => (
                      <li
                        key={a.account_id}
                        className="flex flex-wrap items-center justify-between gap-2 py-2"
                      >
                        <AccountIdentity
                          name={names.get(a.account_id) ?? a.account_name}
                          slug={a.provider_slug}
                          brand={actions.byAccount.get(a.account_id)?.brand}
                          wrap
                        />
                        <span className="text-muted-foreground tabular-nums">
                          {a.queued
                            ? 'Queued'
                            : `Indexing · ${a.files.toLocaleString()}${a.more ? '+' : ''} ${a.files === 1 ? 'file' : 'files'} indexed`}
                          {a.updated_at && Number.isFinite(Date.parse(a.updated_at)) && (
                            <time dateTime={a.updated_at} className="block text-xs">
                              Updated {clock.format(Date.parse(a.updated_at))}
                            </time>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </section>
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
