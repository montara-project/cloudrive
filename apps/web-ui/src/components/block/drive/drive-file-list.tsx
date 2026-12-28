import { formatBytes } from '@cloudrive/shared/lib'
import { hrefToLocation } from '@cloudrive/shared/lib'
import { IconFolder } from '@tabler/icons-react'
import { Link } from '@tanstack/react-router'
import { formatDistanceToNow } from 'date-fns'

import type { DriveEntry } from '@/lib/api/services/types/s3'

import FileIcon from '@/components/block/dashboard/file-icon'
import { AccountIdentity } from '@/components/layout/account-identity'
import { listingLabels } from '@/components/layout/account-labels'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'

import { DriveMenu, useDriveActions } from './drive-actions'
import { DriveRowsSkeleton } from './drive-views'
import { Files701Panel } from './files701'
import { readHref } from './google-read-link'
import { ShortcutIcon } from './shortcut-icon'

export type DriveFileRow = {
  /** Stable key — callers build it from whatever makes the row unique. */
  id: string
  entry?: DriveEntry
  account?: string
  unlinked?: boolean
  type?: 'file' | 'folder'
  /** Path or file name; the basename is what the row displays. */
  name: string
  size: number
  content_type?: string
  last_modified: string
  /** Where the file lives — the provider account, or the gateway bucket. */
  source_name: string
  brand?: string
  provider_slug?: string
}

type DriveFileListProps = {
  files: DriveFileRow[]
  isLoading: boolean
  /** Rendered instead of the rows when the listing came back empty. */
  emptyMessage: string
  /** Trailing column label — "Bucket" for gateway listings, "Location" for drives. */
  sourceLabel?: string
  /** Built by the caller so the row lands on the object in its own context. */
  hrefFor: (file: DriveFileRow) => string
}

function basename(name: string) {
  const segments = name.split('/').filter(Boolean)
  return segments[segments.length - 1] ?? name
}

/**
 * DriveFileList renders one flat list of files with their origin, size and
 * age. It backs the Recent / Starred / Shared listings, which differ only in
 * where the rows come from — the query stays with the page so each view can
 * pick its own endpoint without the list knowing about it.
 */
export default function DriveFileList({
  files,
  isLoading,
  emptyMessage,
  sourceLabel = 'Location',
  hrefFor,
}: DriveFileListProps) {
  const { orgId, wsId } = useWorkspaceContext()
  const actions = useDriveActions(wsId)
  if (isLoading && !files.length) {
    return <DriveRowsSkeleton />
  }

  if (files.length === 0) {
    return (
      <p className="py-12 text-center text-sm text-muted-foreground max-md:py-8">{emptyMessage}</p>
    )
  }

  const names = listingLabels(
    actions.names,
    files.flatMap((f) => (f.entry ? [f.entry] : []))
  )
  files = files.map((f) => {
    const id = f.entry?.account_id ?? f.account
    const source = actions.byAccount.get(id ?? '')
    const slug = f.provider_slug || source?.slug
    const label = id ? (names.get(id) ?? f.source_name) : f.source_name
    return {
      ...f,
      source_name: label,
      brand: source?.brand,
      provider_slug: slug,
      entry: f.entry ? { ...f.entry, account_name: label } : undefined,
    }
  })
  function origin(file: DriveFileRow) {
    const href = hrefFor(file)
    const entry = file.entry
    if (entry?.provider_slug !== 'google_drive' || !href.startsWith('/drive?')) return href
    const id = entry.type === 'folder' ? entry.id : entry.parent_id
    return id ? href + '&folderId=' + encodeURIComponent(id) : href
  }
  const entries = files.flatMap((f) => (f.entry ? [f.entry] : []))
  return (
    <div className="@container">
      <Files701Panel files={actions.files} />
      <div className="min-w-0 text-sm">
        <div className="flex items-center gap-3 sticky top-0 z-10 rounded-t-lg border-b bg-muted px-3 py-2 text-xs font-medium text-muted-foreground">
          <span className="flex-1">Name</span>
          <span className="hidden w-[24%] @2xl:block">{sourceLabel}</span>
          <span className="hidden @2xl:block w-36">Last modified</span>
          <span className="hidden @2xl:block @2xl:w-20 text-right">Size</span>
        </div>

        {files.map((file) => (
          <div
            key={file.id}
            className="flex flex-wrap justify-end items-center border-b last:border-b-0"
          >
            <Link
              disabled={file.unlinked && !file.entry?.read_only}
              {...hrefToLocation(
                file.entry?.read_only
                  ? readHref(orgId, wsId, file.entry.account_id, file.entry.id, false)
                  : origin(file)
              )}
              className="flex min-w-0 flex-1 @max-[16rem]:basis-full items-center gap-2 px-2 @2xl:gap-3 @2xl:px-3 core-list-row transition-colors last:border-b-0 hover:bg-muted/40"
            >
              <div className="flex min-w-0 flex-1 items-center gap-[12px] @max-[12rem]:flex-col @max-[12rem]:items-start">
                <ShortcutIcon shortcut={file.entry?.shortcut}>
                  {file.type === 'folder' ? (
                    <IconFolder className="size-5 shrink-0" />
                  ) : (
                    <FileIcon fileName={file.name} contentType={file.content_type} />
                  )}
                </ShortcutIcon>
                <div className="min-w-0 max-w-full">
                  <p className="text-sm font-medium wrap-anywhere @2xl:truncate">
                    {basename(file.name)}
                    {!file.entry?.shortcut && file.unlinked && ' (outside My Drive)'}
                  </p>
                  <p className="wrap-anywhere text-xs text-muted-foreground @2xl:hidden">
                    <AccountIdentity
                      wrap
                      name={file.source_name}
                      brand={file.brand}
                      slug={file.provider_slug}
                    />
                    {file.type !== 'folder' &&
                      !file.entry?.shortcut &&
                      ' · ' + formatBytes(file.size)}
                  </p>
                  {/* Only worth a second line when the path adds information the
                    basename does not already show. */}
                  {file.name !== basename(file.name) && (
                    <p className="truncate text-xs text-muted-foreground">{file.name}</p>
                  )}
                </div>
              </div>

              <div className="hidden w-[24%] items-center gap-2 @2xl:flex">
                <span className="min-w-0 text-muted-foreground">
                  <AccountIdentity
                    name={file.source_name}
                    brand={file.brand}
                    slug={file.provider_slug}
                  />
                </span>
              </div>

              <span className="hidden @2xl:block w-36 truncate text-muted-foreground">
                {file.type === 'folder'
                  ? '—'
                  : formatDistanceToNow(new Date(file.last_modified), { addSuffix: true })}
              </span>

              <span className="hidden @2xl:block @2xl:w-20 text-right text-muted-foreground tabular-nums">
                {file.type === 'folder' || file.entry?.shortcut ? '—' : formatBytes(file.size)}
              </span>
            </Link>
            {file.entry && !file.unlinked && (
              <DriveMenu entries={entries} entry={file.entry} actions={actions} />
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

/**
 * useDriveFileHref builds the link back to a file's origin. Recent and Starred
 * list gateway objects, which live under their bucket's keys; Settings → S3
 * Gateway with the `buckets` view keeps the destination tab stable so the row does not land on the
 * credentials tab by default.
 */
export function useDriveFileHref() {
  const { orgId, wsId } = useWorkspaceContext()

  return (bucket?: string) => {
    const params = new URLSearchParams({ tab: 's3' })
    if (orgId) params.set('org', orgId)
    if (wsId) params.set('ws', wsId)
    params.set('view', 'buckets')
    if (bucket) params.set('bucket', bucket)
    return `/settings?${params.toString()}`
  }
}
