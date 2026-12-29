import { formatBytes, hrefToLocation } from '@cloudrive/shared/lib'
import { LoadingRows } from '@cloudrive/shared/ui'
import { IconArrowDown, IconArrowUp, IconFolder } from '@tabler/icons-react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { formatDistanceToNow } from 'date-fns'
import { useState } from 'react'

import { AccountIdentity } from '@/components/layout/account-identity'
import { listingLabels } from '@/components/layout/account-labels'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'
import { entryKey } from '@/lib/api/services/types/s3'

import { DriveMenu, useDriveActions } from '../drive/drive-actions'
import { GoogleReadLink } from '../drive/google-read-link'
import { ShortcutIcon } from '../drive/shortcut-icon'
import FileIcon from './file-icon'

const RECENT_LIMIT = 8

/**
 * Recent files reads the account-root listing the Drive page already uses, so
 * the dashboard adds no endpoint of its own. Only files count as recent: an
 * untouched root folder says nothing about recent work. The Modified column
 * is the sort control, matching the design's ordered column.
 */
export default function RecentFiles() {
  const { orgId, wsId } = useWorkspaceContext()
  const actions = useDriveActions(wsId)
  const [newestFirst, setNewestFirst] = useState(true)
  const { data, isLoading, isError } = useInfiniteQuery(queries.drive.list(wsId))
  const entries = (data?.pages[0]?.data ?? []).filter(
    (entry) => entry.type === 'file' && !entry.unlinked
  )
  const names = listingLabels(actions.names, entries)
  const files = entries
    .map((file) => ({ ...file, account_name: names.get(file.account_id) ?? file.account_name }))
    .sort((a, b) => {
      const delta = Date.parse(a.last_modified) - Date.parse(b.last_modified)
      return newestFirst ? -delta : delta
    })
    .slice(0, RECENT_LIMIT)

  const driveLink = () => {
    const params = new URLSearchParams()
    if (orgId) params.set('org', orgId)
    if (wsId) params.set('ws', wsId)
    const query = params.toString()
    return '/drive' + (query ? '?' + query : '')
  }

  return (
    <section className="@container flex min-w-0 flex-col rounded-xl border bg-card">
      <div className="flex flex-wrap items-start justify-between gap-3 px-4 pt-4 pb-3 md:px-5">
        <div className="min-w-0">
          <h2 className="text-[17px] font-extrabold tracking-tight text-foreground sm:text-[19px]">
            Recent files
          </h2>
          <p className="mt-0.5 text-[13px] font-semibold text-muted-foreground">
            Top-level files from connected accounts
          </p>
        </div>
        <Link
          {...hrefToLocation(driveLink())}
          className="inline-flex items-center gap-1.5 rounded-md text-[13px] font-bold text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          Open All Files
        </Link>
      </div>

      {files.length ? (
        <>
          <div className="grid grid-cols-[minmax(0,1fr)_28px] items-center gap-3 border-y bg-muted/40 px-4 py-2 text-xs font-bold tracking-wide text-muted-foreground md:px-5 @2xl:grid-cols-[minmax(0,1fr)_132px_78px_132px_28px]">
            <span>Name</span>
            <span className="hidden @2xl:block">Account</span>
            <span className="hidden text-right @2xl:block">Size</span>
            <button
              type="button"
              onClick={() => setNewestFirst((value) => !value)}
              aria-label={`Sort by modified, ${newestFirst ? 'newest' : 'oldest'} first`}
              className="hidden cursor-pointer items-center gap-1 rounded-sm text-left font-bold hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none @2xl:flex"
            >
              Modified
              {newestFirst ? (
                <IconArrowDown aria-hidden="true" className="size-3.5" />
              ) : (
                <IconArrowUp aria-hidden="true" className="size-3.5" />
              )}
            </button>
            <span className="sr-only">Actions</span>
          </div>
          <ul>
            {files.map((file) => (
              <li
                key={entryKey(file)}
                className="grid grid-cols-[minmax(0,1fr)_28px] items-center gap-3 border-b px-4 py-2.5 last:border-b-0 hover:bg-muted/40 md:px-5 @2xl:grid-cols-[minmax(0,1fr)_132px_78px_132px_28px]"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <ShortcutIcon shortcut={file.shortcut}>
                    {file.type === 'folder' ? (
                      <IconFolder className="size-4.5 shrink-0 text-muted-foreground" />
                    ) : (
                      <FileIcon fileName={file.name} contentType={file.content_type} />
                    )}
                  </ShortcutIcon>
                  <div className="min-w-0 flex-1">
                    {file.read_only ? (
                      <GoogleReadLink entry={file} />
                    ) : (
                      <p
                        className="text-sm font-semibold wrap-anywhere @2xl:truncate"
                        title={file.name}
                      >
                        {file.name}
                      </p>
                    )}
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground @2xl:hidden">
                      <AccountIdentity
                        wrap
                        name={file.account_name}
                        brand={actions.byAccount.get(file.account_id)?.brand}
                        slug={file.provider_slug || actions.byAccount.get(file.account_id)?.slug}
                      />
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{formatBytes(file.size)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{modified(file.last_modified)}</span>
                    </p>
                  </div>
                </div>
                <span className="hidden min-w-0 text-[13px] font-semibold text-foreground/80 @2xl:block">
                  <AccountIdentity
                    name={file.account_name}
                    brand={actions.byAccount.get(file.account_id)?.brand}
                    slug={file.provider_slug || actions.byAccount.get(file.account_id)?.slug}
                  />
                </span>
                <span className="hidden text-right text-[13px] font-semibold text-muted-foreground tabular-nums @2xl:block">
                  {file.shortcut ? '—' : formatBytes(file.size)}
                </span>
                <span className="hidden text-[13px] font-semibold text-muted-foreground @2xl:block">
                  {modified(file.last_modified)}
                </span>
                <DriveMenu entries={files} entry={file} actions={actions} />
              </li>
            ))}
          </ul>
        </>
      ) : isLoading ? (
        <div className="border-t px-4 py-3 md:px-5">
          <LoadingRows count={4} label="Loading files…" rowClassName="min-h-12" />
        </div>
      ) : (
        <EmptyRecent isError={isError} />
      )}
    </section>
  )
}

function modified(value: string) {
  return formatDistanceToNow(new Date(value), { addSuffix: true })
}

function EmptyRecent({ isError }: { isError: boolean }) {
  return (
    <div className="flex flex-col items-center gap-2 border-t px-6 py-8 text-center">
      <img
        src="/static/images/dashboard-recent-files.jpg"
        alt=""
        aria-hidden="true"
        width={1254}
        height={836}
        className="h-32 w-auto rounded-lg object-contain dark:opacity-80"
      />
      <p className="text-base font-extrabold text-foreground">
        {isError ? 'Recent files could not load' : 'No recent files yet'}
      </p>
      <p className="max-w-[42ch] text-sm font-medium text-muted-foreground">
        {isError
          ? 'Refresh the page, or open All Files to check the account listing directly.'
          : 'After you connect an account, recently modified files from its top-level folder appear here.'}
      </p>
    </div>
  )
}
