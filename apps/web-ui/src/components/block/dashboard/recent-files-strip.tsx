import { formatBytes } from '@cloudrive/shared/lib'
import { LoadingRows } from '@cloudrive/shared/ui'
import { IconFolder } from '@tabler/icons-react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'

import { AccountIdentity } from '@/components/layout/account-identity'
import { listingLabels } from '@/components/layout/account-labels'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'
import { entryKey } from '@/lib/api/services/types/s3'

import { DriveMenu, DriveToolbar, useDriveActions } from '../drive/drive-actions'
import { GoogleReadLink } from '../drive/google-read-link'
import { ShortcutIcon } from '../drive/shortcut-icon'
import FileIcon from './file-icon'

export default function RecentFilesStrip() {
  const { wsId } = useWorkspaceContext()
  const actions = useDriveActions(wsId)
  const { data, isLoading, isError } = useInfiniteQuery(queries.drive.list(wsId))
  // The Drive endpoint returns folders first, then files by modification time.
  const recent = (data?.pages[0]?.data ?? [])
    .filter((entry) => entry.type === 'file' || entry.shortcut)
    .slice(0, 8)
  const names = listingLabels(actions.names, recent)
  const files = recent.map((file) => ({
    ...file,
    account_name: names.get(file.account_id)!,
  }))

  return (
    <section className="min-w-0 rounded-xl border bg-card wrap-anywhere px-2 sm:px-5 py-4 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold tracking-tight">Recent files at account roots</h2>
        <Link to="/drive" className="text-sm font-medium text-primary hover:underline">
          Open All Files
        </Link>
      </div>
      <div className="mt-3 [&_button]:max-w-full [&_button]:h-auto [&_button]:min-h-9 [&_button]:whitespace-normal">
        <DriveToolbar actions={actions} />
      </div>
      {files.length ? (
        <ul className="mt-3 grid gap-3 md:grid-cols-2">
          {files.map((file) => (
            <li
              key={entryKey(file)}
              className="flex min-w-0 flex-wrap items-center gap-2 rounded-xl border bg-background p-2 sm:p-3"
            >
              <ShortcutIcon shortcut={file.shortcut}>
                {file.type === 'folder' ? (
                  <IconFolder />
                ) : (
                  <FileIcon fileName={file.name} contentType={file.content_type} />
                )}
              </ShortcutIcon>
              <div className="min-w-0 flex-auto basis-24">
                {file.read_only ? (
                  <GoogleReadLink entry={file} />
                ) : (
                  <p className="wrap-anywhere text-base md:text-sm font-medium">{file.name}</p>
                )}
                <p className="wrap-anywhere text-xs text-muted-foreground">
                  {file.type === 'folder'
                    ? 'Folder'
                    : file.shortcut
                      ? 'Shortcut'
                      : formatBytes(file.size)}{' '}
                  ·{' '}
                  <AccountIdentity
                    wrap
                    name={file.account_name}
                    brand={actions.byAccount.get(file.account_id)?.brand}
                    slug={file.provider_slug || actions.byAccount.get(file.account_id)?.slug}
                  />
                </p>
              </div>
              <DriveMenu entries={files} entry={file} actions={actions} />
            </li>
          ))}
        </ul>
      ) : isLoading ? (
        <LoadingRows
          count={4}
          label="Loading files…"
          className="mt-3 grid gap-3 md:grid-cols-2"
          rowClassName="min-h-16 rounded-xl border p-3"
        />
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">
          {isError ? 'Could not load files.' : 'No files to show.'}
        </p>
      )}
    </section>
  )
}
