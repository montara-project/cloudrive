import { ProviderIcon } from '@cloudrive/shared/block'
import { cn, formatBytes } from '@cloudrive/shared/lib'
import { Skeleton } from '@cloudrive/shared/ui'
import { IconArrowDown, IconArrowUp, IconFolderFilled } from '@tabler/icons-react'
import { format } from 'date-fns'
import { useRef } from 'react'

import type { DriveEntry } from '@/lib/api/services/types/s3'

import FileIcon from '@/components/block/dashboard/file-icon'
import { entryKey } from '@/lib/api/services/types/s3'

import type { MenuHandle } from './drive-actions'
import type { SortOrder, SortField } from './drive-display'
import type { groupEntries } from './drive-group'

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

type DriveEntriesViewProps = {
  actions: ReturnType<typeof useDriveActions>
  groups: ReturnType<typeof groupEntries>
  entries: DriveEntry[]
  starredSet: ReadonlySet<string>
  onOpenFolder: (name: string, account: string) => void
  starBusy: boolean
  onToggleStar: (entry: DriveEntry, prefix: string, id: string) => void

  grid: boolean
  showAccount: boolean
  selected: string
  select: (id: string) => void
  sort: SortOrder
  changeSort: (field: SortField) => void
}

function Entry({ entry, options }: { entry: DriveEntry; options: DriveEntriesViewProps }) {
  const {
    actions,
    entries,
    starredSet,
    onOpenFolder,
    onToggleStar,
    starBusy,
    grid,
    showAccount,
    selected,
    select,
  } = options
  const prefix = entry.prefix ?? actions.prefix
  const key = entryKey(entry, prefix)
  const folder = entry.type === 'folder'
  const menu = useRef<MenuHandle>(null)
  const touch = useRef(false)
  const starKey = starredId(entry.account_id, entry.name, prefix, entry.type)
  const google = entry.provider_slug === 'google_drive'
  const size = folder ? '—' : formatBytes(entry.size)
  const date = folder ? '—' : format(new Date(entry.last_modified), 'd MMM yyyy')
  const name = entry.unlinked
    ? entry.name + ' (outside My Drive)'
    : (entry.prefix ?? '') + entry.name
  function open() {
    if (entry.unlinked) return
    if (folder) onOpenFolder(prefix + entry.name, entry.account_id)
    else menu.current?.preview()
  }
  return (
    <div
      data-entry=""
      tabIndex={0}
      role="button"
      aria-label={name}
      aria-pressed={selected === key}
      className={cn(
        'group cursor-default select-none outline-offset-[-2px] hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-primary aria-pressed:bg-primary/10 aria-pressed:ring-1 aria-pressed:ring-primary/30 aria-pressed:ring-inset',
        grid
          ? 'relative rounded-lg border p-3'
          : 'flex h-14 items-center gap-3 border-b border-border/60 px-2 @2xl:h-10 @2xl:px-3'
      )}
      onPointerDown={(e) => {
        touch.current = e.pointerType !== 'mouse'
      }}
      onClick={(e) => {
        select(key)
        if (touch.current || e.detail === 0) open()
      }}
      onDoubleClick={(e) => {
        if (!(e.target as HTMLElement).closest('button')) open()
      }}
      onContextMenu={(e) => {
        if (entry.unlinked || !e.currentTarget.contains(e.target as Node)) return
        e.preventDefault()
        select(key)
        menu.current?.show({ x: e.clientX, y: e.clientY })
      }}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return
        if (e.key === 'Enter') open()
        else if (e.key === ' ') select(key)
        else if (e.key === 'Escape') select('')
        else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
          select(key)
          menu.current?.show()
        } else {
          if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key))
            return
          const rows = Array.from(
            e.currentTarget.closest('[data-entries]')!.querySelectorAll<HTMLElement>('[data-entry]')
          )
          const cols = grid
            ? getComputedStyle(
                e.currentTarget.closest('[data-entries]')!
              ).gridTemplateColumns.split(' ').length
            : 1
          const index = rows.indexOf(e.currentTarget)
          const next: Record<string, number> = {
            Home: 0,
            End: rows.length - 1,
            ArrowUp: index - cols,
            ArrowDown: index + cols,
            ArrowLeft: index - 1,
            ArrowRight: index + 1,
          }
          rows[next[e.key]]?.focus()
        }
        e.preventDefault()
      }}
    >
      <div
        className={
          grid ? 'flex min-w-0 flex-col gap-2' : 'flex min-w-0 flex-1 items-center gap-2.5'
        }
      >
        {folder ? (
          <IconFolderFilled
            className={cn('shrink-0 text-primary', grid ? 'size-9' : 'mx-0.5 size-5')}
          />
        ) : (
          <FileIcon
            fileName={entry.name}
            contentType={entry.content_type}
            className={grid ? 'size-9' : 'size-6 rounded-md [&_svg]:size-[18px]'}
          />
        )}
        <div className="min-w-0">
          <p title={name} className="truncate text-[13px] font-medium">
            {name}
          </p>
          <p className={cn('truncate text-xs text-muted-foreground', !grid && '@2xl:hidden')}>
            {showAccount && entry.account_name + ' · '}
            {folder ? 'Folder' : size + ' · ' + date}
          </p>
        </div>
      </div>
      {!grid && (
        <>
          {showAccount && (
            <div className="hidden w-[23%] items-center gap-2 text-xs text-muted-foreground @2xl:flex">
              <ProviderIcon slug={entry.provider_slug} className="size-5 shrink-0 rounded" />
              <span className="truncate" title={entry.account_name}>
                {entry.account_name}
              </span>
            </div>
          )}
          <span className="hidden w-20 text-right text-xs text-muted-foreground tabular-nums @2xl:block">
            {size}
          </span>
          <span className="hidden w-28 text-right text-xs text-muted-foreground tabular-nums @2xl:block">
            {date}
          </span>
        </>
      )}
      <div
        className={cn(
          'flex w-16 shrink-0 items-center justify-end',
          grid && 'absolute top-2 right-2'
        )}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        {!entry.unlinked && (
          <>
            <StarToggle
              disabled={
                google && (starBusy || !actions.targets.some((t) => t.id === entry.account_id))
              }
              active={!!entry.starred || starredSet.has(starKey)}
              label={
                entry.name +
                (google
                  ? starredSet.has(starKey)
                    ? ' on this device'
                    : ' in the connected Google account'
                  : '')
              }
              onToggle={() => onToggleStar(entry, prefix, starKey)}
            />
            <DriveMenu
              ref={menu}
              openFolder={folder ? open : undefined}
              entry={entry}
              entries={entries}
              actions={actions}
            />
          </>
        )}
      </div>
    </div>
  )
}

export function DriveEntries(options: DriveEntriesViewProps) {
  const { groups, grid, showAccount, actions, sort, changeSort } = options
  function heading(field: SortField, label: string, classes: string) {
    return (
      <button
        className={cn('cursor-pointer items-center gap-1 hover:text-primary', classes)}
        onClick={() => changeSort(field)}
      >
        {label}
        {sort.field === field &&
          (sort.direction === 'desc' ? (
            <IconArrowDown className="size-3.5 text-primary" />
          ) : (
            <IconArrowUp className="size-3.5 text-primary" />
          ))}
      </button>
    )
  }
  return (
    <div
      data-entries=""
      className={
        grid
          ? 'grid grid-cols-[repeat(auto-fill,minmax(min(145px,100%),1fr))] gap-2 py-3 @2xl:grid-cols-[repeat(auto-fill,minmax(185px,1fr))]'
          : ''
      }
    >
      {!grid && (
        <div className="sticky top-0 z-10 flex h-9 items-center gap-3 border-y bg-muted px-3 text-xs font-medium text-muted-foreground">
          {heading('name', 'Name', 'flex flex-1')}
          {showAccount && <span className="hidden w-[23%] @2xl:block">Storage account</span>}
          {heading('size', 'Size', 'hidden w-20 justify-end @2xl:flex')}
          {heading('modified', 'Modified', 'hidden w-28 justify-end @2xl:flex')}
          <span className="w-16" />
        </div>
      )}
      {groups.map((group) => (
        <section key={group.label} className="contents">
          {group.label && (
            <h2 className="col-span-full truncate border-b bg-muted/40 px-3 py-2 text-xs font-semibold">
              {group.label} · {group.entries.length}
            </h2>
          )}
          {group.entries.map((entry) => (
            <Entry key={entryKey(entry, actions.prefix)} entry={entry} options={options} />
          ))}
        </section>
      ))}
    </div>
  )
}
