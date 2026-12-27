import { formatBytes } from '@cloudrive/shared/lib'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'

import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'

import { DriveMenu, DriveToolbar, useDriveActions } from '../drive/drive-actions'
import FileIcon from './file-icon'

export default function RecentFilesStrip() {
  const { wsId } = useWorkspaceContext()
  const actions = useDriveActions(wsId)
  const { data, isLoading, isError } = useQuery(queries.drive.list(wsId))
  // The Drive endpoint returns folders first, then files by modification time.
  const files = (data?.data ?? []).filter((entry) => entry.type === 'file').slice(0, 8)

  return (
    <section className="min-w-0 rounded-xl border bg-card px-5 py-4 shadow-xs">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold tracking-tight">Recent files in My Drive root</h2>
        <Link to="/drive" className="text-sm font-medium text-primary hover:underline">
          Open My Drive
        </Link>
      </div>
      <div className="mt-3">
        <DriveToolbar actions={actions} />
      </div>
      {files.length ? (
        <ul className="mt-3 grid gap-3 md:grid-cols-2">
          {files.map((file, index) => (
            <li
              key={`${file.account_id}/${file.name}/${index}`}
              className="flex min-w-0 items-center gap-3 rounded-xl border bg-background p-3"
            >
              <FileIcon fileName={file.name} contentType={file.content_type} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{file.name}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {formatBytes(file.size)} · {file.account_name}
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
