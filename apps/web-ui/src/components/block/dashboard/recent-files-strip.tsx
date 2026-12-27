import { formatBytes } from '@cloudrive/shared/lib'
import { IconFolder } from '@tabler/icons-react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'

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
  const files = (data?.pages[0]?.data ?? [])
    .filter((entry) => entry.type === 'file' || entry.shortcut)
    .slice(0, 8)
    .map((file) => ({
      ...file,
      account_name: actions.names.get(file.account_id) ?? file.account_name,
    }))

  return (
    <section className="min-w-0 rounded-xl border bg-card px-5 py-4 shadow-xs">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold tracking-tight">Recent files at account roots</h2>
        <Link to="/drive" className="text-sm font-medium text-primary hover:underline">
          Open All Files
        </Link>
      </div>
      <div className="mt-3">
        <DriveToolbar actions={actions} />
      </div>
      {files.length ? (
        <ul className="mt-3 grid gap-3 md:grid-cols-2">
          {files.map((file) => (
            <li
              key={entryKey(file)}
              className="flex min-w-0 items-center gap-3 rounded-xl border bg-background p-3"
            >
              <ShortcutIcon shortcut={file.shortcut}>
                {file.type === 'folder' ? (
                  <IconFolder />
                ) : (
                  <FileIcon fileName={file.name} contentType={file.content_type} />
                )}
              </ShortcutIcon>
              <div className="min-w-0 flex-1">
                {file.read_only ? (
                  <GoogleReadLink entry={file} />
                ) : (
                  <p className="truncate text-sm font-medium">{file.name}</p>
                )}
                <p className="truncate text-xs text-muted-foreground">
                  {file.type === 'folder'
                    ? 'Folder'
                    : file.shortcut
                      ? 'Shortcut'
                      : formatBytes(file.size)}{' '}
                  · {file.account_name}
                </p>
              </div>
              <DriveMenu entries={files} entry={file} actions={actions} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">
          {isLoading ? 'Loading files…' : isError ? 'Could not load files.' : 'No files to show.'}
        </p>
      )}
    </section>
  )
}
