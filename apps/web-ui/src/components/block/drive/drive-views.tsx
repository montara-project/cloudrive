import { cn, formatBytes, hrefToLocation } from '@cloudrive/shared/lib'
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuCheckboxItem,
  Checkbox,
  LoadingRows,
  Skeleton,
} from '@cloudrive/shared/ui'
import { IconArrowDown, IconArrowUp, IconFolder, IconColumns } from '@tabler/icons-react'
import { useNavigate } from '@tanstack/react-router'
import { format, differenceInCalendarDays } from 'date-fns'
import { useRef, useState, type ReactNode, type Ref } from 'react'

import type { DriveEntry } from '@/lib/api/services/types/s3'

import FileIcon from '@/components/block/dashboard/file-icon'
import { AccountIdentity } from '@/components/layout/account-identity'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { entryKey } from '@/lib/api/services/types/s3'

import type { MenuHandle } from './drive-actions'
import type { SortOrder, SortField } from './drive-display'
import type { groupEntries } from './drive-group'

import { formatRelTime } from '../settings/s3-parts'
import { Access, FileInfo } from './drive-access'
import { DriveMenu, type useDriveActions } from './drive-actions'
import { canSelect } from './drive-display'
import { readHref } from './google-read-link'
import { EmptyBadge } from './shared-controls'
import { ShortcutIcon } from './shortcut-icon'
import StarToggle from './star-toggle'
import { starredId } from './starred-store'

const gridLayout =
  'grid grid-cols-[repeat(auto-fill,minmax(min(9.0625rem,100%),1fr))] gap-2 px-2 py-3 @2xl:grid-cols-[repeat(auto-fill,minmax(11.5625rem,1fr))] @2xl:px-[18px]'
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
  toggle?: (id: string, range?: boolean) => void
  pageSelection?: { count: number; selected: number; toggle: () => void }
  columns?: Set<string>
  selected: string
  select: (id: string) => void
  sort: SortOrder
  changeSort: (field: SortField) => void
  /** Row scroll container excludes the header. */
  ref?: Ref<HTMLDivElement>
  children?: ReactNode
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

function modifiedDate(value: string) {
  const date = new Date(value)
  const days = differenceInCalendarDays(new Date(), date)
  return days === 0 ? formatRelTime(value) : days === 1 ? 'Yesterday' : format(date, 'MMM d, yyyy')
}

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
  const { actions, entries, grid, showAccount, selected, select, columns } = options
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
    !Number.isFinite(Date.parse(entry.last_modified)) || entry.last_modified.startsWith('0001-')
      ? '—'
      : modifiedDate(entry.last_modified)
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
        'group cursor-default select-none outline-offset-[-2px] hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-primary aria-selected:bg-primary/10 aria-selected:hover:bg-primary/10',
        grid
          ? 'relative rounded-lg border p-3'
          : 'flex min-h-16 items-center gap-3 border-b border-border/60 px-2 py-0.5 @max-[15rem]:flex-wrap @max-sm:gap-1 @2xl:min-h-(--file-row-height) @2xl:px-[18px]'
      )}
      onPointerDown={(e) => {
        touch.current = e.pointerType !== 'mouse'
      }}
      onClick={(e) => {
        if (e.shiftKey && options.toggle) return options.toggle(key, true)
        if ((e.ctrlKey || e.metaKey) && options.toggle) return options.toggle(key)
        if (!options.toggle || canSelect(entry)) select(key)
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
        if (e.key === 'Escape') {
          select('')
          return
        }
        if (e.target !== e.currentTarget) return
        if (e.key === 'Enter') open()
        else if (e.key === ' ') {
          if (options.toggle) options.toggle(key, e.shiftKey)
          else select(key)
        } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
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
            : 'flex min-w-0 flex-1 items-center gap-1.5 @2xl:gap-2.5 @max-[15rem]:basis-full'
        }
      >
        {options.toggle && canSelect(entry) && (
          <Checkbox
            aria-label={'Select ' + entry.name}
            checked={options.checked?.has(key)}
            className="relative after:absolute after:-inset-y-3.5 after:-inset-x-1.5 border-[#AFC4DF] rounded-[4px] @2xl:mr-2 size-4"
            onClick={(e) => {
              e.stopPropagation()
              options.toggle?.(key, e.shiftKey)
            }}
            tabIndex={active ? 0 : -1}
          />
        )}
        {!grid && options.toggle && !canSelect(entry) && <span className="w-6 shrink-0" />}
        <ShortcutIcon shortcut={entry.shortcut}>
          {folder ? (
            <IconFolder
              className={cn(
                'shrink-0 text-primary',
                grid ? 'size-9' : 'size-[30px] rounded-lg bg-primary/10 p-1.5'
              )}
            />
          ) : (
            <FileIcon
              fileName={entry.name}
              contentType={entry.content_type}
              className={grid ? 'size-9' : 'size-[30px] rounded-lg [&_svg]:size-[18px]'}
            />
          )}
        </ShortcutIcon>
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-1">
            <p
              data-name=""
              title={name}
              className={cn(
                'min-w-0 text-sm font-bold wrap-anywhere @2xl:truncate',
                options.openReadEntry && 'cursor-pointer hover:underline'
              )}
            >
              {name}
            </p>
            {entry.empty_subtree && <EmptyBadge />}
            {!options.openReadEntry && (!entry.read_only || entry.shortcut) && !entry.unlinked && (
              <span className="[@media(hover:hover)]:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 has-aria-pressed:opacity-100 max-md:opacity-100!">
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
              </span>
            )}
          </div>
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
          {showAccount && !columns?.has('Account') && (
            <div
              role="gridcell"
              className="hidden min-w-0 w-[18%] items-center gap-2 text-[13.5px] font-bold text-muted-foreground @2xl:flex"
            >
              <AccountIdentity
                name={entry.account_name}
                slug={entry.provider_slug || source?.slug}
                brand={source?.brand}
                provider={source?.provider}
              />
            </div>
          )}
          {options.toggle && !columns?.has('Access') && (
            <span
              role="gridcell"
              className="hidden w-22 items-center gap-2 text-[13px] text-muted-foreground @4xl:flex"
            >
              <Access entry={entry} />
            </span>
          )}
          {!columns?.has('Size') && (
            <span
              role="gridcell"
              className="hidden w-16 wrap-anywhere text-right text-[13px] text-muted-foreground tabular-nums @2xl:block"
            >
              {size}
            </span>
          )}
          {!columns?.has('Modified') && (
            <span
              role="gridcell"
              title={entry.last_modified}
              className="hidden w-24 text-right text-[13px] text-muted-foreground tabular-nums @2xl:block"
            >
              {date}
            </span>
          )}
        </>
      )}
      {!options.openReadEntry && (
        <div
          className={cn(
            'ml-auto flex shrink-0 items-center justify-end gap-1 text-muted-foreground @max-sm:flex-col @max-sm:gap-0 @2xl:w-[calc(3*var(--action-size)+8px)]',
            grid && 'absolute top-2 right-2 @2xl:w-auto'
          )}
          role="gridcell"
          tabIndex={-1}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          {!grid && (
            <span className="[@media(hover:hover)]:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 max-md:opacity-100!">
              <FileInfo entry={entry} prefix={prefix} tabIndex={active ? 0 : -1} />
            </span>
          )}
          {(!entry.read_only || entry.shortcut) && !entry.unlinked && (
            <DriveMenu
              quick={!grid}
              tabIndex={active ? 0 : -1}
              ref={menu}
              openFolder={folder ? open : undefined}
              entry={entry}
              entries={entries}
              actions={actions}
            />
          )}
        </div>
      )}
    </div>
  )
}

export function DriveEntries(props: DriveEntriesViewProps) {
  const { ref, children, ...options } = props
  const { groups, grid, showAccount, actions, sort, changeSort, pageSelection } = options
  const [columns, setColumns] = useState(new Set<string>())
  const [focused, setFocus] = useState('')
  const first = groups[0]?.entries[0]
  const hasEntries = groups.some((g) => g.entries.length > 0)
  const current = groups.some((g) => g.entries.some((e) => entryKey(e, actions.prefix) === focused))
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
  const pageCheckbox = pageSelection && (
    <Checkbox
      className="relative after:absolute after:-inset-y-3 after:-inset-x-1.5 @2xl:mr-2 size-4 rounded-[4px] border-[#AFC4DF]"
      aria-label="Select page"
      disabled={!pageSelection.count}
      checked={
        pageSelection.selected === 0
          ? false
          : pageSelection.selected === pageSelection.count
            ? true
            : 'indeterminate'
      }
      onCheckedChange={pageSelection.toggle}
    />
  )
  return (
    <div
      role="grid"
      aria-multiselectable={!!options.toggle}
      aria-label="Files"
      className="flex h-full min-h-0 flex-1 flex-col"
    >
      {!grid && (
        <div
          role="row"
          className="flex min-h-10 shrink-0 items-center gap-3 overflow-hidden border-b bg-card px-2 [scrollbar-gutter:stable] scrollbar-seamless @2xl:px-[18px] text-[13px] font-extrabold text-muted-foreground"
        >
          {pageCheckbox}
          {heading('name', 'Name', 'flex flex-1')}
          {showAccount && !columns.has('Account') && (
            <span className="hidden w-[18%] @2xl:block">Account</span>
          )}
          {options.toggle && !columns.has('Access') && (
            <span className="hidden w-22 @4xl:block">Access</span>
          )}
          {!columns.has('Size') && heading('size', 'Size', 'hidden w-16 justify-end @2xl:flex')}
          {!columns.has('Modified') &&
            heading('modified', 'Modified', 'hidden w-24 justify-end @2xl:flex')}
          {options.toggle && (
            <div className="hidden w-[calc(3*var(--action-size)+8px)] justify-end @2xl:flex">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    className="core-action"
                    aria-label="Choose columns"
                    title="Choose columns"
                  >
                    <IconColumns />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {[...(showAccount ? ['Account'] : []), 'Access', 'Size', 'Modified'].map(
                    (label) => (
                      <DropdownMenuCheckboxItem
                        key={label}
                        checked={!columns.has(label)}
                        onCheckedChange={(show) => {
                          const next = new Set(columns)
                          if (show) next.delete(label)
                          else next.add(label)
                          setColumns(next)
                        }}
                      >
                        {label}
                      </DropdownMenuCheckboxItem>
                    )
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          )}
        </div>
      )}
      <div
        ref={ref}
        className={cn(
          'min-h-0 flex-1 overflow-y-auto overscroll-contain scrollbar-seamless',
          !grid && '[scrollbar-gutter:stable]'
        )}
      >
        {children && (
          <div role="row" className="has-[>[role=gridcell]:empty]:hidden">
            <div role="gridcell">{children}</div>
          </div>
        )}
        <div data-entries="" className={grid ? gridLayout : 'contents'}>
          {grid && hasEntries && pageCheckbox && (
            <div className="col-span-full flex items-center gap-1 text-sm font-bold">
              {pageCheckbox}Select page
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
                  options={{ ...options, columns }}
                />
              ))}
            </section>
          ))}
        </div>
      </div>
    </div>
  )
}
