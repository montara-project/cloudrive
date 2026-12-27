import { ProviderIcon } from '@cloudrive/shared/block'
import { cn, formatBytes } from '@cloudrive/shared/lib'
import { Skeleton } from '@cloudrive/shared/ui'
import { IconArrowDown, IconArrowUp, IconFolder } from '@tabler/icons-react'
import { format } from 'date-fns'

import type { DriveEntry } from '@/lib/api/services/types/s3'

import FileIcon from '@/components/block/dashboard/file-icon'
import { entryKey } from '@/lib/api/services/types/s3'

import type { groupEntries } from './drive-group'

import { DriveMenu, type useDriveActions } from './drive-actions'
import { GoogleReadLink } from './google-read-link'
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
  if (event.target !== event.currentTarget) return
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
  groups: ReturnType<typeof groupEntries>
  entries: DriveEntry[]
  starredSet: ReadonlySet<string>
  onOpenFolder: (name: string, account: string) => void
  starBusy: boolean
  onToggleStar: (entry: DriveEntry, prefix: string, id: string) => void
}

export function DriveListView({
  actions,
  groups,
  entries,
  starredSet,
  sortDir,
  onToggleSortDir,
  onOpenFolder,
  onToggleStar,
  starBusy,
}: DriveEntriesViewProps & {
  sortDir: 'desc' | 'asc'
  onToggleSortDir: () => void
}) {
  return (
    <div className="text-sm">
      <div className="flex items-center gap-3 border-b bg-muted/40 px-5 py-2.5 text-xs font-medium text-muted-foreground">
        <span className="flex-1">Name</span>
        <span className="hidden w-56 md:block">Storage account</span>
        <span className="hidden md:block w-20 text-right">Size</span>
        <button
          type="button"
          className="hidden md:inline-flex w-36 cursor-pointer items-center gap-1 hover:text-foreground"
          onClick={onToggleSortDir}
        >
          Modified
          {sortDir === 'desc' ? (
            <IconArrowDown className="size-3.5" />
          ) : (
            <IconArrowUp className="size-3.5" />
          )}
        </button>
        <span className="hidden md:block w-20" />
      </div>

      {groups.map((group) => (
        <section key={group.label} className="contents">
          {group.label && (
            <h2 className="col-span-full border-b bg-muted/40 px-5 py-2 text-sm font-semibold">
              {group.label}
            </h2>
          )}
          {group.entries.map((entry) => {
            const isFolder = entry.type === 'folder'
            const openByName = isFolder && !entry.read_only && !entry.unlinked
            const prefix = entry.prefix ?? actions.prefix
            const starKey = starredId(entry.account_id, entry.name, prefix, entry.type)
            return (
              <div
                key={entryKey(entry, prefix)}
                className={cn(
                  'flex items-center gap-3 border-b border-border/60 px-5 py-3 last:border-b-0',
                  openByName && 'cursor-pointer hover:bg-muted/40'
                )}
                onClick={
                  openByName ? () => onOpenFolder(prefix + entry.name, entry.account_id) : undefined
                }
                onKeyDown={
                  openByName
                    ? (e) =>
                        handleFolderKeyDown(e, () =>
                          onOpenFolder(prefix + entry.name, entry.account_id)
                        )
                    : undefined
                }
                role={openByName ? 'button' : undefined}
                tabIndex={openByName ? 0 : undefined}
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <EntryIcon entry={entry} />
                  <div className="min-w-0">
                    <p className="truncate font-medium">
                      {entry.read_only ? (
                        <GoogleReadLink entry={entry} />
                      ) : entry.unlinked ? (
                        entry.name + ' (outside My Drive)'
                      ) : (
                        (entry.prefix ?? '') + entry.name
                      )}
                    </p>
                    <p className="text-xs text-muted-foreground break-words md:hidden">
                      {entry.account_name} ·{' '}
                      {isFolder
                        ? 'Folder'
                        : (entry.shortcut ? 'Shortcut' : formatBytes(entry.size)) +
                          ' · ' +
                          format(new Date(entry.last_modified), 'd MMM yyyy')}
                    </p>
                  </div>
                </div>

                <div className="hidden w-56 items-center gap-2 md:flex">
                  <ProviderIcon slug={entry.provider_slug} className="size-6 rounded-md" />
                  <span className="truncate text-muted-foreground">{entry.account_name}</span>
                </div>

                <span className="hidden md:block w-20 text-right text-muted-foreground tabular-nums">
                  {isFolder ? '—' : entry.shortcut ? 'Shortcut' : formatBytes(entry.size)}
                </span>
                <span className="hidden md:block w-36 truncate text-muted-foreground">
                  {isFolder ? '—' : format(new Date(entry.last_modified), 'd MMM yyyy')}
                </span>
                <span className="w-8 shrink-0">
                  {!entry.read_only && !entry.unlinked && (
                    <DriveMenu entry={entry} entries={entries} actions={actions} />
                  )}
                </span>
                <span className="w-8">
                  {!entry.read_only && !entry.unlinked && (
                    <StarToggle
                      disabled={
                        entry.provider_slug === 'google_drive' &&
                        (starBusy ||
                          !actions.targets.some((target) => target.id === entry.account_id))
                      }
                      active={!!entry.starred || starredSet.has(starKey)}
                      label={
                        entry.provider_slug === 'google_drive'
                          ? entry.name +
                            (starredSet.has(starKey)
                              ? ' on this device'
                              : ' in the connected Google account')
                          : entry.name
                      }
                      onToggle={() => onToggleStar(entry, prefix, starKey)}
                    />
                  )}
                </span>
              </div>
            )
          })}
        </section>
      ))}
    </div>
  )
}

export function DriveGridView({
  actions,
  groups,
  entries,
  starredSet,
  onOpenFolder,
  onToggleStar,
  starBusy,
}: DriveEntriesViewProps) {
  return (
    <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3 lg:grid-cols-4">
      {groups.map((group) => (
        <section key={group.label} className="contents">
          {group.label && (
            <h2 className="col-span-full border-b bg-muted/40 px-5 py-2 text-sm font-semibold">
              {group.label}
            </h2>
          )}
          {group.entries.map((entry) => {
            const isFolder = entry.type === 'folder'
            const openByName = isFolder && !entry.read_only && !entry.unlinked
            const prefix = entry.prefix ?? actions.prefix
            const starKey = starredId(entry.account_id, entry.name, prefix, entry.type)
            return (
              <div
                key={entryKey(entry, prefix)}
                className={cn(
                  'group relative rounded-xl border p-3 transition-colors',
                  openByName && 'cursor-pointer hover:border-primary/40 hover:bg-muted/40'
                )}
                onClick={
                  openByName ? () => onOpenFolder(prefix + entry.name, entry.account_id) : undefined
                }
                onKeyDown={
                  openByName
                    ? (e) =>
                        handleFolderKeyDown(e, () =>
                          onOpenFolder(prefix + entry.name, entry.account_id)
                        )
                    : undefined
                }
                role={openByName ? 'button' : undefined}
                tabIndex={openByName ? 0 : undefined}
              >
                <span className="absolute top-2 right-10">
                  {!entry.read_only && !entry.unlinked && (
                    <DriveMenu entry={entry} entries={entries} actions={actions} />
                  )}
                </span>

                <span className="absolute top-2 right-2 md:opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100 has-aria-pressed:opacity-100">
                  {!entry.read_only && !entry.unlinked && (
                    <StarToggle
                      disabled={
                        entry.provider_slug === 'google_drive' &&
                        (starBusy ||
                          !actions.targets.some((target) => target.id === entry.account_id))
                      }
                      active={!!entry.starred || starredSet.has(starKey)}
                      label={
                        entry.provider_slug === 'google_drive'
                          ? entry.name +
                            (starredSet.has(starKey)
                              ? ' on this device'
                              : ' in the connected Google account')
                          : entry.name
                      }
                      onToggle={() => onToggleStar(entry, prefix, starKey)}
                    />
                  )}
                </span>
                <EntryIcon entry={entry} />
                <p className="mt-2.5 truncate text-sm font-medium">
                  {entry.read_only ? (
                    <GoogleReadLink entry={entry} />
                  ) : entry.unlinked ? (
                    entry.name + ' (outside My Drive)'
                  ) : (
                    (entry.prefix ?? '') + entry.name
                  )}
                </p>
                <p className="truncate text-xs text-muted-foreground">{entry.account_name}</p>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {isFolder
                    ? 'Folder'
                    : `${entry.shortcut ? 'Shortcut' : formatBytes(entry.size)} · ${format(new Date(entry.last_modified), 'd MMM yyyy')}`}
                </p>
              </div>
            )
          })}
        </section>
      ))}
    </div>
  )
}
