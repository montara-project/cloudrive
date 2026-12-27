import { ProviderIcon } from '@cloudrive/shared/block'
import { cn, formatBytes } from '@cloudrive/shared/lib'
import { Skeleton } from '@cloudrive/shared/ui'
import { IconArrowDown, IconArrowUp, IconFolder } from '@tabler/icons-react'
import { format } from 'date-fns'
import { useQueryState } from 'nuqs'

import type { DriveEntry } from '@/lib/api/services/types/s3'

import FileIcon from '@/components/block/dashboard/file-icon'

import { DriveMenu, type useDriveActions } from './drive-actions'
import StarToggle from './star-toggle'
import { starredId } from './starred-store'

export function DriveRowsSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className="space-y-4 p-5">
      {Array.from({ length: count }, (_, index) => (
        <div key={`skeleton-row-${index}`} className="flex items-center gap-3">
          <Skeleton className="size-9 rounded-lg" />
          <Skeleton className="h-4 flex-1" />
          <Skeleton className="h-3 w-32" />
          <Skeleton className="h-3 w-16" />
        </div>
      ))}
    </div>
  )
}

function handleFolderKeyDown(event: React.KeyboardEvent, onOpen: () => void) {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    onOpen()
  }
}

function EntryIcon({ entry }: { entry: DriveEntry }) {
  if (entry.type === 'folder') {
    return (
      <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted">
        <IconFolder className="size-4.5 text-muted-foreground" />
      </div>
    )
  }
  return <FileIcon fileName={entry.name} contentType={entry.content_type} />
}

type DriveEntriesViewProps = {
  actions: ReturnType<typeof useDriveActions>
  entries: DriveEntry[]
  starredSet: ReadonlySet<string>
  onOpenFolder: (name: string, account: string) => void
  onToggleStar: (id: string) => void
}

function useFileStarId() {
  const [prefix] = useQueryState('prefix')
  return (entry: DriveEntry) => starredId(entry.account_id, entry.name, prefix ?? '')
}

export function DriveListView({
  actions,
  entries,
  starredSet,
  sortDir,
  onToggleSortDir,
  onOpenFolder,
  onToggleStar,
}: DriveEntriesViewProps & {
  sortDir: 'desc' | 'asc'
  onToggleSortDir: () => void
}) {
  const fileStarId = useFileStarId()
  return (
    <div className="text-sm">
      <div className="flex items-center gap-3 border-b bg-muted/40 px-5 py-2.5 text-xs font-medium text-muted-foreground">
        <span className="flex-1">Name</span>
        <span className="hidden w-56 md:block">Owner</span>
        <button
          type="button"
          className="inline-flex w-36 cursor-pointer items-center gap-1 hover:text-foreground"
          onClick={onToggleSortDir}
        >
          Last modified
          {sortDir === 'desc' ? (
            <IconArrowDown className="size-3.5" />
          ) : (
            <IconArrowUp className="size-3.5" />
          )}
        </button>
        <span className="w-20 text-right">Size</span>
      </div>

      {entries.map((entry, index) => {
        const isFolder = entry.type === 'folder'
        const starKey = fileStarId(entry)
        return (
          <div
            key={`${entry.account_id}/${entry.name}/${index}`}
            className={cn(
              'flex items-center gap-3 border-b border-border/60 px-5 py-3 last:border-b-0',
              isFolder && 'cursor-pointer hover:bg-muted/40'
            )}
            onClick={isFolder ? () => onOpenFolder(entry.name, entry.account_id) : undefined}
            onKeyDown={
              isFolder
                ? (e) => handleFolderKeyDown(e, () => onOpenFolder(entry.name, entry.account_id))
                : undefined
            }
            role={isFolder ? 'button' : undefined}
            tabIndex={isFolder ? 0 : undefined}
          >
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <EntryIcon entry={entry} />
              <span className="truncate font-medium">{entry.name}</span>
            </div>

            <div className="hidden w-56 items-center gap-2 md:flex">
              <ProviderIcon slug={entry.provider_slug} className="size-6 rounded-md" />
              <span className="truncate text-muted-foreground">{entry.account_name}</span>
            </div>

            <span className="w-36 truncate text-muted-foreground">
              {isFolder ? '—' : format(new Date(entry.last_modified), 'd MMM yyyy')}
            </span>

            <span className="w-20 text-right text-muted-foreground tabular-nums">
              {isFolder ? '—' : formatBytes(entry.size)}
            </span>

            <DriveMenu entry={entry} actions={actions} />
            <span className="w-8">
              {!isFolder && (
                <StarToggle
                  active={starredSet.has(starKey)}
                  label={entry.name}
                  onToggle={() => onToggleStar(starKey)}
                />
              )}
            </span>
          </div>
        )
      })}
    </div>
  )
}

export function DriveGridView({
  actions,
  entries,
  starredSet,
  onOpenFolder,
  onToggleStar,
}: DriveEntriesViewProps) {
  const fileStarId = useFileStarId()
  return (
    <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3 lg:grid-cols-4">
      {entries.map((entry, index) => {
        const isFolder = entry.type === 'folder'
        const starKey = fileStarId(entry)
        return (
          <div
            key={`${entry.account_id}/${entry.name}/${index}`}
            className={cn(
              'group relative rounded-xl border p-3 transition-colors',
              isFolder && 'cursor-pointer hover:border-primary/40 hover:bg-muted/40'
            )}
            onClick={isFolder ? () => onOpenFolder(entry.name, entry.account_id) : undefined}
            onKeyDown={
              isFolder
                ? (e) => handleFolderKeyDown(e, () => onOpenFolder(entry.name, entry.account_id))
                : undefined
            }
            role={isFolder ? 'button' : undefined}
            tabIndex={isFolder ? 0 : undefined}
          >
            <span className="absolute top-2 right-10">
              <DriveMenu entry={entry} actions={actions} />
            </span>
            {!isFolder && (
              <span className="absolute top-2 right-2 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                <StarToggle
                  active={starredSet.has(starKey)}
                  label={entry.name}
                  onToggle={() => onToggleStar(starKey)}
                />
              </span>
            )}
            <EntryIcon entry={entry} />
            <p className="mt-2.5 truncate text-sm font-medium">{entry.name}</p>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              {isFolder
                ? 'Folder'
                : `${formatBytes(entry.size)} · ${format(new Date(entry.last_modified), 'd MMM yyyy')}`}
            </p>
          </div>
        )
      })}
    </div>
  )
}
