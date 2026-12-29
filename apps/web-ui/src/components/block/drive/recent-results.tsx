import { cn, formatBytes, hrefToLocation } from '@cloudrive/shared/lib'
import {
  Button,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@cloudrive/shared/ui'
import {
  IconArrowDown,
  IconArrowUp,
  IconChevronDown,
  IconChevronRight,
  IconColumns,
  IconExternalLink,
  IconFolder,
  IconFolderOpen,
  IconStar,
} from '@tabler/icons-react'
import { Link } from '@tanstack/react-router'
import { format } from 'date-fns'
import { useRef, useState, type CSSProperties, type ReactNode } from 'react'

import googleDrive from '@/assets/googleDrive.svg'
import { AccountIdentity } from '@/components/layout/account-identity'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'

import type { MenuHandle, useDriveActions } from './drive-actions'
import type { RecentEntry, RecentFilters } from './recent-display'

import { formatRelTime } from '../settings/s3-parts'
import { CategoryThumbnail } from './category-thumbnail'
import { FileInfo } from './drive-access'
import { DriveMenu } from './drive-actions'
import { useDriveFileHref } from './drive-file-list'
import { Files701Panel } from './files701'
import { readHref } from './google-read-link'
import { recentPeriod } from './recent-display'
import { ShortcutIcon } from './shortcut-icon'

type Props = {
  files: RecentEntry[]
  actions: ReturnType<typeof useDriveActions>
  grid: boolean
  now: Date
}

const columns = { Source: '15.5%', Location: '18%', Size: '8%', 'Last modified': '17%' }
const row = 'items-center gap-x-3 px-[18px] @min-[52rem]:grid @min-[52rem]:grid-cols-(--columns)'

function RecentItem({
  file,
  files,
  grid,
  actions,
  now,
  hidden,
}: Props & { file: RecentEntry; hidden: Set<string> }) {
  const { orgId, wsId } = useWorkspaceContext()
  const bucketHref = useDriveFileHref()
  const menu = useRef<MenuHandle>(null)
  const { name, prefix, account_id: account, account_name, last_modified: modified } = file
  const folder = prefix.slice(0, -1) || 'Root folder'
  const params = new URLSearchParams({ org: orgId, ws: wsId, account, prefix })
  if (file.type === 'folder') params.set('folderId', file.id)
  const origin = file.bucket
    ? bucketHref(file.bucket)
    : file.read_only
      ? readHref(orgId, wsId, account, file.id, false)
      : '/drive?' + params
  const disabled = file.unlinked && !file.read_only
  const canPreview =
    !!file.id &&
    !file.unlinked &&
    !file.read_only &&
    !file.shortcut &&
    file.type === 'file' &&
    actions.byAccount.has(account) &&
    !!name.trim() &&
    !/[/\\]|^\.{1,2}$/.test(name)
  const title = (
    <span
      className={cn(
        'flex min-w-0 items-center gap-2',
        grid && 'mt-1 min-h-7 pr-9 text-[15px] font-extrabold max-md:min-h-11 max-md:pr-11'
      )}
    >
      <span className="truncate" title={name}>
        {name}
        {disabled && ' (outside My Drive)'}
      </span>
      {file.starred && <IconStar aria-label="Starred" className="size-4 shrink-0 text-amber-600" />}
    </span>
  )
  const content = (
    <>
      <ShortcutIcon shortcut={file.shortcut}>
        {file.type === 'folder' ? (
          <IconFolder className={grid ? 'h-40 w-full bg-muted p-12' : 'size-[30px]'} />
        ) : (
          <CategoryThumbnail
            small={!grid}
            file={file}
            wsId={wsId}
            enabled={canPreview && (file.category === 'image' || file.category === 'video')}
          />
        )}
      </ShortcutIcon>
      {title}
    </>
  )
  const nameClass = cn(
    'min-w-0 cursor-pointer rounded-lg text-left font-bold hover:text-primary focus-visible:ring-2',
    grid
      ? 'block w-full [&>span:first-child]:aspect-[409/162] [&>span:first-child]:max-h-[200px]'
      : 'flex max-w-full items-center gap-2.5 text-[14.5px] max-md:min-h-11'
  )
  const open = canPreview ? (
    <button
      type="button"
      className={nameClass}
      aria-label={'Preview ' + name}
      onClick={() => menu.current?.preview()}
    >
      {content}
    </button>
  ) : (
    <Link {...hrefToLocation(origin)} disabled={disabled} className={nameClass}>
      {content}
    </Link>
  )
  const source = (
    <div className="flex min-w-0 items-center gap-2 font-bold">
      {file.provider_slug === 'google_drive' ? (
        <>
          <img src={googleDrive} width={18} height={18} alt="Google Drive" className="shrink-0" />
          <span className="truncate" title={account_name}>
            {account_name}
          </span>
        </>
      ) : (
        <AccountIdentity
          name={account_name}
          slug={file.provider_slug}
          brand={actions.byAccount.get(account)?.brand}
        />
      )}
    </div>
  )
  const location = (
    <Link
      {...hrefToLocation(origin)}
      disabled={disabled}
      aria-label={file.bucket ? 'View bucket ' + file.bucket : 'Open location of ' + name}
      title={folder}
      className="flex min-w-0 items-center gap-2 rounded text-muted-foreground hover:text-primary hover:underline focus-visible:ring-2"
    >
      {grid ? (
        <IconChevronRight className="size-3 shrink-0" />
      ) : (
        <IconFolderOpen className="size-4 shrink-0" />
      )}
      <span className="truncate">{folder}</span>
    </Link>
  )
  const [period] = recentPeriod(modified, now)
  const date = (
    <time
      dateTime={modified}
      title={period === 'Unknown date' ? period : format(modified, 'PPpp')}
      className="whitespace-nowrap text-[13px] @max-[23rem]:text-xs text-muted-foreground tabular-nums"
    >
      {period === 'Unknown date'
        ? '—'
        : period === 'Today'
          ? formatRelTime(modified)
          : format(modified, period === 'Yesterday' ? 'h:mm a' : 'MMM d, h:mm a')}
    </time>
  )
  const controls = (
    <div
      className={cn(
        'flex items-center justify-end gap-1 text-muted-foreground max-md:[&_button]:size-11',
        grid
          ? 'absolute right-0 bottom-0'
          : '@max-[52rem]:absolute @max-[52rem]:top-2 @max-[52rem]:right-1'
      )}
    >
      {file.bucket ? (
        <Button asChild variant="ghost" size="icon" className="core-action max-md:size-11">
          <Link
            {...hrefToLocation(origin)}
            aria-label={'View bucket mapping for ' + name}
            title="View bucket mapping"
          >
            <IconExternalLink />
          </Link>
        </Button>
      ) : (
        <>
          {!grid && !disabled && (
            <div className="hidden items-center gap-1 @min-[52rem]:flex [@media(hover:hover)]:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100">
              <Button asChild size="icon" variant="ghost" className="core-action">
                <Link
                  {...hrefToLocation(origin)}
                  title="Open location"
                  aria-label={'Open location for ' + name}
                >
                  <IconFolderOpen />
                </Link>
              </Button>
              <FileInfo entry={file} prefix={prefix} tabIndex={0} />
            </div>
          )}
          <DriveMenu ref={menu} entry={file} entries={files} actions={actions} horizontal />
        </>
      )}
    </div>
  )
  if (grid)
    return (
      <li className="min-w-0">
        <div className="relative">
          {open}
          {controls}
        </div>
        <div className="mt-0.5 flex min-w-0 items-center gap-2 text-[13px] text-muted-foreground max-sm:flex-wrap">
          {source}
          {location}
          <span className="ml-auto">{date}</span>
        </div>
      </li>
    )
  return (
    <li
      className={cn(
        row,
        'group relative grid min-h-[45px] grid-cols-2 border-t py-1 hover:bg-primary/5 focus-within:bg-primary/5 @max-[52rem]:gap-y-1 @max-[52rem]:px-3 @max-[52rem]:py-2 @max-[52rem]:text-xs'
      )}
    >
      <div className="min-w-0 @max-[52rem]:col-span-full @max-[52rem]:pr-11">{open}</div>
      {!hidden.has('Source') && source}
      {!hidden.has('Location') && location}
      {!hidden.has('Size') && (
        <span className="text-[13px] text-muted-foreground tabular-nums @min-[52rem]:text-right">
          {file.type === 'folder' || file.shortcut ? '—' : formatBytes(file.size)}
        </span>
      )}
      {!hidden.has('Last modified') && <div className="@min-[64rem]:pl-10">{date}</div>}
      {controls}
    </li>
  )
}

export function RecentResults({
  files,
  actions,
  grid,
  now,
  filters,
  reverse,
  children,
}: Props & {
  filters: RecentFilters
  reverse: () => void
  children: ReactNode
}) {
  const [hidden, setHidden] = useState(new Set<string>())
  const [closed, setClosed] = useState(new Set<string>())
  const groups = new Map<string, { label: string; detail: string; items: RecentEntry[] }>()
  for (const file of files) {
    const [label, detail] =
      filters.group === 'date'
        ? recentPeriod(file.last_modified, now, filters.time)
        : [filters.group === 'source' ? file.account_name : '', '']
    const key = filters.group === 'source' ? file.sourceKey : label
    if (!groups.has(key)) groups.set(key, { label, detail, items: [] })
    groups.get(key)!.items.push(file)
  }
  const entries = files.filter((f) => !!f.id)
  const visible = Object.entries(columns).filter(([field]) => !hidden.has(field))
  const widths = ['minmax(0,1fr)', ...visible.map(([, width]) => width), '96px'].join(' ')
  const Arrow = filters.order === 'desc' ? IconArrowDown : IconArrowUp
  return (
    <div
      className={grid ? 'space-y-3' : 'rounded-2xl border'}
      style={{ '--columns': widths } as CSSProperties}
    >
      <Files701Panel files={actions.files} />
      {!grid && (
        <div
          className={cn(
            row,
            'sticky top-0 z-10 hidden min-h-[39px] rounded-t-2xl bg-muted text-[13px] font-extrabold text-muted-foreground'
          )}
        >
          <span>Name</span>
          {visible.map(([field]) =>
            field === 'Last modified' ? (
              <button
                key={field}
                type="button"
                onClick={reverse}
                className="flex cursor-pointer items-center gap-1 rounded hover:text-primary focus-visible:ring-2 @min-[64rem]:pl-10"
              >
                {field}
                <Arrow
                  className="size-4 text-primary"
                  aria-label={filters.order === 'desc' ? 'Descending' : 'Ascending'}
                />
              </button>
            ) : (
              <span key={field} className={field === 'Size' ? 'text-right' : ''}>
                {field}
              </span>
            )
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="icon"
                variant="ghost"
                className="ml-auto size-8"
                aria-label="Choose columns"
              >
                <IconColumns />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {Object.keys(columns).map((field) => (
                <DropdownMenuCheckboxItem
                  key={field}
                  checked={!hidden.has(field)}
                  onCheckedChange={(checked) => {
                    const next = new Set(hidden)
                    if (checked) next.delete(field)
                    else next.add(field)
                    setHidden(next)
                  }}
                >
                  {field}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
      {[...groups].map(([key, { label, detail, items }]) => {
        const collapsed = !grid && closed.has(key)
        const heading = (
          <>
            {label}
            <span className="text-[13px] font-semibold text-muted-foreground">{detail}</span>
          </>
        )
        return (
          <section key={key}>
            {label && (
              <h2>
                {grid ? (
                  <span className="mb-2 flex items-center gap-2.5 text-base font-extrabold wrap-anywhere">
                    {heading}
                  </span>
                ) : (
                  <button
                    type="button"
                    aria-expanded={!collapsed}
                    className="flex min-h-9 w-full cursor-pointer items-center gap-2.5 border-t bg-muted/70 px-[18px] text-left font-extrabold wrap-anywhere hover:bg-muted focus-visible:ring-2 max-md:min-h-11"
                    onClick={() => {
                      const next = new Set(closed)
                      if (collapsed) next.delete(key)
                      else next.add(key)
                      setClosed(next)
                    }}
                  >
                    <IconChevronDown
                      className={cn(
                        'size-4 shrink-0 text-muted-foreground',
                        collapsed && '-rotate-90'
                      )}
                    />
                    {heading}
                  </button>
                )}
              </h2>
            )}
            {!collapsed && (
              <ul
                className={
                  grid
                    ? 'grid gap-[18px] @min-[36rem]:grid-cols-2 @min-[58rem]:grid-cols-3'
                    : undefined
                }
              >
                {items.map((file) => (
                  <RecentItem
                    key={JSON.stringify([file.sourceKey, file.id || file.prefix + file.name])}
                    file={file}
                    files={entries}
                    actions={actions}
                    now={now}
                    grid={grid}
                    hidden={hidden}
                  />
                ))}
              </ul>
            )}
          </section>
        )
      })}
      {children}
    </div>
  )
}
