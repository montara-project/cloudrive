import { cn, formatBytes, hrefToLocation } from '@cloudrive/shared/lib'
import { Checkbox, LoadingRows, Skeleton } from '@cloudrive/shared/ui'
import { IconArrowDown, IconArrowUp, IconFolderFilled } from '@tabler/icons-react'
import { useNavigate } from '@tanstack/react-router'
import { format } from 'date-fns'
import { useRef, useState } from 'react'

import type { DriveEntry } from '@/lib/api/services/types/s3'

import FileIcon from '@/components/block/dashboard/file-icon'
import { AccountIdentity } from '@/components/layout/account-identity'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { entryKey } from '@/lib/api/services/types/s3'

import type { MenuHandle } from './drive-actions'
import type { SortOrder, SortField } from './drive-display'
import type { groupEntries } from './drive-group'

import { DriveMenu, type useDriveActions } from './drive-actions'
import { readHref } from './google-read-link'
import { ShortcutIcon } from './shortcut-icon'
import StarToggle from './star-toggle'
import { starredId } from './starred-store'

const gridLayout =
  'grid grid-cols-[repeat(auto-fill,minmax(min(9.0625rem,100%),1fr))] gap-2 py-3 @2xl:grid-cols-[repeat(auto-fill,minmax(11.5625rem,1fr))]'
export function DriveRowsSkeleton({ grid = false }: { grid?: boolean }) {
  if (!grid)
    return (
      <LoadingRows
        label="Loading files…"
        count={6}
        rowClassName="min-h-16 border-b px-2 @2xl:min-h-(--file-row-height) @2xl:px-3"
        details
      />
    )
  return (
    <div className={gridLayout}>
      <span role="status" className="sr-only">
        Loading files…
      </span>
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} aria-hidden className="rounded-lg border p-3">
          <Skeleton className="mx-auto my-4 size-10" />
          <Skeleton className="h-3 w-3/4" />
          <Skeleton className="mt-2 h-2 w-1/2" />
        </div>
      ))}
    </div>
  )
}

type DriveEntriesViewProps = {
  actions: ReturnType<typeof useDriveActions>
  groupByAccount?: boolean
  groups: ReturnType<typeof groupEntries>
  entries: DriveEntry[]
  grid: boolean
  showAccount: boolean
  checked?: Set<string>
  toggle?: (id: string) => void
  selected: string
  select: (id: string) => void
  sort: SortOrder
  changeSort: (field: SortField) => void
} & (
  | { openReadEntry: (entry: DriveEntry) => void }
  | {
      openReadEntry?: never
      starredSet: ReadonlySet<string>
      onOpenFolder: (name: string, account: string, folderId?: string) => void
      starBusy: boolean
      onToggleStar: (entry: DriveEntry, prefix: string, id: string) => void
    }
)

function Entry({
  active,
  focus,
  entry,
  options,
}: {
  active: boolean
  focus: () => void
  entry: DriveEntry
  options: DriveEntriesViewProps
}) {
  const { actions, entries, grid, showAccount, selected, select } = options
  const { orgId, wsId } = useWorkspaceContext()
  const navigate = useNavigate()
  const prefix = entry.prefix ?? actions.prefix
  const key = entryKey(entry, prefix)
  const source = actions.byAccount.get(entry.account_id)
  const folder = entry.type === 'folder'
  const menu = useRef<MenuHandle>(null)
  const touch = useRef(false)
  const starKey = starredId(entry.account_id, entry.name, prefix, entry.type)
  const google = entry.provider_slug === 'google_drive'
  const size = folder || entry.shortcut ? '—' : formatBytes(entry.size)
  const date =
    (folder && !options.openReadEntry) ||
    !Number.isFinite(Date.parse(entry.last_modified)) ||
    entry.last_modified.startsWith('0001-')
      ? '—'
      : format(new Date(entry.last_modified), 'd MMM yyyy')
  const name = options.openReadEntry
    ? entry.name
    : entry.unlinked
      ? entry.name + ' (outside My Drive)'
      : (entry.prefix ?? '') + entry.name
  function open() {
    if (options.openReadEntry) return options.openReadEntry(entry)
    if (entry.read_only) {
      if (entry.id)
        void navigate(hrefToLocation(readHref(orgId, wsId, entry.account_id, entry.id, false)))
      return
    }
    if (entry.unlinked) return
    if (folder)
      options.onOpenFolder(prefix + entry.name, entry.account_id, google ? entry.id : undefined)
    else menu.current?.preview()
  }
  return (
    <div
      data-entry=""
      data-read-only={!!options.openReadEntry || entry.read_only || undefined}
      tabIndex={active ? 0 : -1}
      onFocus={focus}
      role="row"
      aria-selected={options.checked?.has(key) ?? selected === key}
      className={cn(
        'group cursor-default select-none outline-offset-[-2px] hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-primary aria-selected:bg-primary/10 aria-selected:ring-1 aria-selected:ring-primary/30 aria-selected:ring-inset',
        grid
          ? 'relative rounded-lg border p-3'
          : 'flex min-h-16 items-center gap-3 border-b border-border/60 px-2 py-0.5 @max-[17rem]:flex-wrap @max-[17rem]:gap-1 @2xl:min-h-(--file-row-height) @2xl:px-3'
      )}
      onPointerDown={(e) => {
        touch.current = e.pointerType !== 'mouse'
      }}
      onClick={(e) => {
        if ((e.ctrlKey || e.metaKey) && options.toggle) return options.toggle(key)
        select(key)
        if (
          touch.current ||
          e.detail === 0 ||
          (options.openReadEntry && (e.target as HTMLElement).closest('[data-name]'))
        )
          open()
      }}
      onDoubleClick={(e) => {
        if (!(e.target as HTMLElement).closest('button')) open()
      }}
      onContextMenu={(e) => {
        if (!e.currentTarget.contains(e.target as Node)) return
        e.preventDefault()
        if (options.openReadEntry || entry.read_only || entry.unlinked) return
        select(key)
        menu.current?.show({ x: e.clientX, y: e.clientY })
      }}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return
        if (e.key === 'Enter') open()
        else if (e.key === ' ') {
          if (options.toggle) options.toggle(key)
          else select(key)
        } else if (e.key === 'Escape') select('')
        else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
          select(key)
          if (!options.openReadEntry && !entry.read_only && !entry.unlinked) menu.current?.show()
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
        role="gridcell"
        className={
          grid
            ? 'flex min-w-0 flex-col gap-2'
            : 'flex min-w-0 flex-1 items-center gap-2.5 @max-[17rem]:basis-full'
        }
      >
        {options.toggle && !entry.unlinked && (!entry.read_only || entry.shortcut) && (
          <Checkbox
            aria-label={'Select ' + entry.name}
            checked={options.checked?.has(key)}
            onClick={(e) => e.stopPropagation()}
            onCheckedChange={() => options.toggle?.(key)}
            tabIndex={active ? 0 : -1}
          />
        )}
        <ShortcutIcon shortcut={entry.shortcut}>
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
        </ShortcutIcon>
        <div className="min-w-0">
          <p
            data-name=""
            title={name}
            className={cn(
              'text-base font-medium wrap-anywhere @2xl:truncate @2xl:text-sm',
              options.openReadEntry && 'cursor-pointer hover:underline'
            )}
          >
            {name}
          </p>
          <div className={cn('text-xs text-muted-foreground', !grid && '@2xl:hidden')}>
            {showAccount && (
              <AccountIdentity
                reflow
                name={entry.account_name}
                slug={entry.provider_slug || source?.slug}
                brand={source?.brand}
                provider={source?.provider}
              />
            )}
            {!folder && (
              <p className="tabular-nums">
                {size} · {date}
              </p>
            )}
          </div>
        </div>
      </div>
      {!grid && (
        <>
          {showAccount && (
            <div
              role="gridcell"
              className="hidden min-w-0 w-[23%] items-center gap-2 text-xs text-muted-foreground @2xl:flex"
            >
              <AccountIdentity
                name={entry.account_name}
                slug={entry.provider_slug || source?.slug}
                brand={source?.brand}
                provider={source?.provider}
              />
            </div>
          )}
          <span
            role="gridcell"
            className="hidden w-20 wrap-anywhere text-right text-xs text-muted-foreground tabular-nums @2xl:block"
          >
            {size}
          </span>
          <span
            role="gridcell"
            className="hidden w-28 wrap-anywhere text-right text-xs text-muted-foreground tabular-nums @2xl:block"
          >
            {date}
          </span>
        </>
      )}
      {!options.openReadEntry && (
        <div
          className={cn(
            'ml-auto flex w-(--row-actions-width) shrink-0 items-center justify-end gap-1',
            grid && 'absolute top-2 right-2'
          )}
          role="gridcell"
          tabIndex={-1}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          {(!entry.read_only || entry.shortcut) && !entry.unlinked && (
            <>
              <StarToggle
                tabIndex={active ? 0 : -1}
                disabled={
                  google &&
                  (options.starBusy || !actions.targets.some((t) => t.id === entry.account_id))
                }
                active={!!entry.starred || options.starredSet.has(starKey)}
                label={
                  entry.name +
                  (google
                    ? options.starredSet.has(starKey)
                      ? ' on this device'
                      : ' in the connected Google account'
                    : '')
                }
                onToggle={() => options.onToggleStar(entry, prefix, starKey)}
              />
              <DriveMenu
                tabIndex={active ? 0 : -1}
                ref={menu}
                openFolder={folder ? open : undefined}
                entry={entry}
                entries={entries}
                actions={actions}
              />
            </>
          )}
        </div>
      )}
    </div>
  )
}

export function DriveEntries(options: DriveEntriesViewProps) {
  const { groups, grid, showAccount, actions, sort, changeSort } = options
  const [focused, setFocus] = useState('')
  const first = groups[0]?.entries[0]
  const current = options.entries.some((e) => entryKey(e, actions.prefix) === focused)
    ? focused
    : first
      ? entryKey(first, actions.prefix)
      : ''
  function heading(field: SortField, label: string, classes: string) {
    return (
      <button
        className={cn('cursor-pointer items-center gap-1 hover:text-primary', classes)}
        aria-label={
          sort.field === field
            ? label + ', sorted ' + (sort.direction === 'asc' ? 'ascending' : 'descending')
            : label
        }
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
      role="grid"
      aria-multiselectable={!!options.toggle}
      aria-label="Files"
      data-entries=""
      className={grid ? gridLayout : ''}
    >
      {!grid && (
        <div className="sticky top-0 z-10 flex min-h-9 @max-[17rem]:static items-center gap-3 border-y bg-muted px-3 text-xs font-medium text-muted-foreground">
          {heading('name', 'Name', 'flex flex-1')}
          {showAccount && (
            <span role="gridcell" className="hidden w-[23%] @2xl:block">
              Storage account
            </span>
          )}
          {heading('size', 'Size', 'hidden w-20 justify-end @2xl:flex')}
          {heading('modified', 'Modified', 'hidden w-28 justify-end @2xl:flex')}
          {!options.openReadEntry && <span className="hidden w-(--row-actions-width) @2xl:block" />}
        </div>
      )}
      {groups.map((group) => (
        <section key={group.key ?? group.label} className="contents">
          {group.label && (
            <h2 className="col-span-full truncate border-b bg-muted/40 px-3 py-2 text-xs font-semibold">
              {options.groupByAccount ? (
                <AccountIdentity
                  brand={actions.byAccount.get(group.entries[0]?.account_id)?.brand}
                  name={group.label}
                  slug={group.entries[0]?.provider_slug}
                />
              ) : (
                group.label
              )}{' '}
              · {group.entries.length}
            </h2>
          )}
          {group.entries.map((entry) => (
            <Entry
              active={current === entryKey(entry, actions.prefix)}
              focus={() => setFocus(entryKey(entry, actions.prefix))}
              key={entryKey(entry, actions.prefix)}
              entry={entry}
              options={options}
            />
          ))}
        </section>
      ))}
    </div>
  )
}
