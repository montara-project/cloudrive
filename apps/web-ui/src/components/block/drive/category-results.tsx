import type { ReactNode } from 'react'

import { cn, formatBytes } from '@cloudrive/shared/lib'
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
  IconColumns,
  IconExternalLink,
  IconChevronRight,
  IconFolderOpen,
  IconStar,
} from '@tabler/icons-react'
import { HardDrive } from 'lucide-react'
import { useRef, useState } from 'react'

import type { CategoryEntry, CategorySource } from '@/lib/api/services/types/s3'

import googleDrive from '@/assets/googleDrive.svg'
import { AccountIdentity } from '@/components/layout/account-identity'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { entryKey } from '@/lib/api/services/types/s3'
import { externalSource, googleFileLink, originLabel } from '@/lib/category-sources'

import type { MenuHandle, useDriveActions } from './drive-actions'
import type { SortOrder, SortField } from './drive-display'

import FileIcon from '../dashboard/file-icon'
import { usePoolSelection } from '../pools/pool-batch'
import { formatRelTime } from '../settings/s3-parts'
import { initialsFor } from '../settings/workspaces-parts'
import { CategoryThumbnail } from './category-thumbnail'
import { CategoryTiles } from './category-tiles'
import { FileInfo } from './drive-access'
import { DriveMenu } from './drive-actions'
import { categoryDay, externalReadable } from './drive-display'
import { ExternalFileMenu } from './external-file-menu'
import { Files701Panel } from './files701'
import { PreviewHost, GalleryBatch } from './preview-host'
import { PoolBadges } from './virtual-drives'

type Props = {
  source?: CategorySource
  files: CategoryEntry[]
  actions: ReturnType<typeof useDriveActions>
  showPools: boolean
  grid: boolean
  tiles?: boolean
  timeline: boolean
  sort: SortOrder
  changeSort: (field: SortField) => void
  children: ReactNode
}

function SourceDetail({
  file,
  source,
  email,
}: {
  file: CategoryEntry
  source: CategorySource
  email?: string
}) {
  if (source === 'shared_drive')
    return (
      <span className="flex min-w-0 items-center gap-2 font-bold">
        <HardDrive className="size-4 shrink-0" />
        <span className="truncate" title={file.drive_name || file.drive_id}>
          {file.drive_name || file.drive_id || '—'}
        </span>
      </span>
    )
  if (source === 'unlinked')
    return (
      <span className="min-w-0 wrap-anywhere @min-[52rem]:truncate" title={email}>
        {email || '—'}
      </span>
    )
  const owner = file.owner?.trim()
  if (!owner) return <span aria-label="Unknown owner">—</span>
  const colors = [
    'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200',
    'bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-200',
    'bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200',
    'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200',
    'bg-pink-100 text-pink-800 dark:bg-pink-950 dark:text-pink-200',
  ]
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span
        aria-hidden
        className={cn(
          'grid size-[26px] shrink-0 place-items-center rounded-full text-[11px] font-extrabold',
          colors[owner.charCodeAt(0) % colors.length]
        )}
      >
        {initialsFor(owner)}
      </span>
      <span className="truncate" title={owner}>
        {owner}
      </span>
    </span>
  )
}

function OpenInDrive({ file, grid }: { file: CategoryEntry; grid: boolean }) {
  const href = googleFileLink(file)
  if (!href) return null
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={'Buka ' + file.name + ' di Google Drive'}
      title="Buka di Google Drive"
      className={cn(
        'flex min-h-8 min-w-8 items-center justify-center gap-2 justify-self-end rounded-lg px-1.5 text-[13px] font-extrabold text-primary group-hover:bg-primary/10 focus-visible:bg-primary/10 focus-visible:ring-2 max-md:size-11',
        grid
          ? 'absolute right-0 bottom-0'
          : '@max-[52rem]:absolute @max-[52rem]:top-2 @max-[52rem]:right-1'
      )}
    >
      {!grid && <span className="hidden @min-[52rem]:inline">Buka di Google Drive</span>}
      <IconExternalLink className="size-4.5 shrink-0" />
    </a>
  )
}

function Location({
  file,
  enabled,
  grid,
}: {
  file: CategoryEntry
  enabled: boolean
  grid: boolean
}) {
  const { orgId, wsId } = useWorkspaceContext()
  const origin = externalSource(file)
  if (origin) {
    const href = enabled ? undefined : googleFileLink(file)
    return (
      <div className="min-w-0 text-xs wrap-anywhere">
        <p>{originLabel({ ...file, source: origin })} · Read-only</p>
        {href && (
          <a
            className="font-bold text-primary hover:underline"
            target="_blank"
            rel="noopener noreferrer"
            href={href}
          >
            Buka di Google Drive
          </a>
        )}
      </div>
    )
  }
  const folder = file.prefix.replace(/\/$/, '') || 'Root folder'
  if (!enabled)
    return (
      <span className="truncate" title={folder}>
        {folder}
      </span>
    )
  const params = new URLSearchParams({
    org: orgId,
    ws: wsId,
    account: file.account_id,
    prefix: file.prefix,
  })
  if (file.prefix && file.parent_id && file.provider_slug === 'google_drive')
    params.set('folderId', file.parent_id)
  return (
    <a
      href={'/drive?' + params}
      title={'Open folder /' + file.prefix}
      aria-label={'Open folder /' + file.prefix + ' for ' + file.name}
      className="flex min-w-0 items-center gap-2 rounded hover:underline focus-visible:ring-2"
    >
      {grid ? (
        <IconChevronRight className="size-3 shrink-0" />
      ) : (
        <IconFolderOpen className="size-4 shrink-0" />
      )}
      <span className="truncate">{folder}</span>
    </a>
  )
}

const columns = ['Account', 'Location', 'Size', 'Modified'] as const
const detailTitle = {
  my_drive: 'Location',
  shared_drive: 'Shared drive',
  shared_with_me: 'Owner',
  unlinked: 'Account email',
}
const layout =
  'min-h-12 items-center gap-3 px-[18px] @min-[52rem]:grid @min-[52rem]:grid-cols-(--columns)'
function CategoryItem({
  file,
  source,
  email,
  actions,
  files,
  grid,
  showPools,
  enabled,
  hidden,
}: Pick<Props, 'source' | 'actions' | 'files' | 'grid' | 'showPools'> & {
  file: CategoryEntry
  enabled: boolean
  email?: string
  hidden: Set<string>
}) {
  const menu = useRef<MenuHandle>(null)
  const externalMenu = useRef<Pick<MenuHandle, 'preview'>>(null)
  const title = (
    <span className="truncate" title={file.name}>
      {file.name}
    </span>
  )
  const remote = source && source !== 'my_drive'
  const origin = externalSource(file)
  const link = remote && !enabled
  const readOnly = remote && (
    <span className="shrink-0 text-xs font-normal text-muted-foreground">Read-only</span>
  )
  const account =
    source && file.provider_slug === 'google_drive' ? (
      <span className="flex min-w-0 items-center gap-2 font-bold">
        <img src={googleDrive} alt="Google Drive" className="size-[18px] shrink-0" />
        <span className="truncate" title={file.account_name}>
          {file.account_name}
        </span>
      </span>
    ) : (
      <AccountIdentity
        name={file.account_name}
        slug={file.provider_slug}
        brand={actions.byAccount.get(file.account_id)?.brand}
      />
    )
  const pools = showPools && <PoolBadges file={file} />
  const location = remote ? (
    <SourceDetail file={file} source={source} email={email} />
  ) : (
    <Location file={file} enabled={enabled} grid={grid} />
  )
  const controls = link ? (
    <OpenInDrive file={file} grid={grid} />
  ) : (
    enabled && (
      <div
        className={cn(
          'flex shrink-0 items-center justify-end gap-1 text-muted-foreground',
          grid
            ? 'absolute right-0 bottom-0 max-md:[&_button]:size-11'
            : '@max-[52rem]:absolute @max-[52rem]:top-2 @max-[52rem]:right-1 max-md:[&_button]:size-11 @max-[52rem]:[&_.core-action:not(:last-child)]:hidden'
        )}
      >
        {!grid && (
          <span className="hidden @min-[52rem]:flex [@media(hover:hover)]:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100">
            <FileInfo
              entry={file}
              prefix={origin ? originLabel({ ...file, source: origin }) + '/' : file.prefix}
              tabIndex={0}
            />
          </span>
        )}
        {origin ? (
          <ExternalFileMenu ref={externalMenu} file={file} actions={actions} quick={!grid} />
        ) : (
          <DriveMenu
            ref={menu}
            entry={file}
            entries={files}
            actions={actions}
            horizontal
            quick={!grid}
          />
        )}
      </div>
    )
  )
  const Preview = link ? 'span' : 'button'
  const preview = link
    ? {}
    : {
        type: 'button' as const,
        disabled: !enabled,
        'aria-label': 'Preview ' + file.name,
        onClick: () => (origin ? externalMenu : menu).current?.preview(),
      }
  if (grid)
    return (
      <li className="group min-w-0">
        <div className="relative">
          <Preview
            {...preview}
            className="block w-full rounded-xl text-left enabled:cursor-pointer enabled:hover:text-primary focus-visible:ring-2 disabled:cursor-default disabled:opacity-60"
          >
            <CategoryThumbnail wsId={actions.wsId} file={file} enabled={enabled} />
            <span className="mt-1 flex min-h-7 items-center pr-9 max-md:pr-11 text-[15px] font-extrabold max-md:min-h-11">
              {title}
            </span>
          </Preview>
          {controls}
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 text-[13px] text-muted-foreground">
          {account}
          {location}
          {readOnly}
        </div>
        {pools}
      </li>
    )
  const day = categoryDay(file.last_modified)
  return (
    <li
      className={cn(
        layout,
        'group relative grid grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] border-t py-1 text-muted-foreground hover:bg-muted/60 focus-within:bg-muted/60 @max-[52rem]:gap-x-3 @max-[52rem]:gap-y-1 @max-[52rem]:px-3 @max-[52rem]:py-2 @max-[52rem]:text-xs'
      )}
    >
      <div className="min-w-0 @max-[52rem]:col-span-full @max-[52rem]:pr-12">
        <Preview
          {...preview}
          className="flex max-w-full enabled:cursor-pointer items-center gap-2.5 rounded-lg text-left text-[14.5px] font-bold text-[#14243C] enabled:hover:text-primary focus-visible:ring-2 disabled:cursor-default disabled:opacity-60 dark:text-foreground max-md:min-h-11"
        >
          {source === 'my_drive' &&
          enabled &&
          (file.category === 'image' || file.category === 'video') ? (
            <CategoryThumbnail small enabled wsId={actions.wsId} file={file} />
          ) : (
            <FileIcon
              fileName={file.name}
              contentType={file.content_type}
              className="size-[30px]"
            />
          )}
          {title}
          {readOnly}
          {file.starred && (
            <IconStar
              aria-label="Starred"
              className="size-4 shrink-0 text-amber-600 dark:text-amber-400"
            />
          )}
        </Preview>
        {pools}
      </div>
      {!hidden.has('Account') && (
        <div className="min-w-0 font-semibold text-[#14243C] dark:text-foreground">{account}</div>
      )}
      {!hidden.has('Location') && location}
      {!hidden.has('Size') && (
        <span className="tabular-nums @min-[52rem]:text-right">{formatBytes(file.size)}</span>
      )}
      {!hidden.has('Modified') && (
        <span className={remote ? '@min-[64rem]:pl-6' : '@min-[64rem]:pl-12'}>
          {day === 'Today' ? formatRelTime(file.last_modified) : day}
        </span>
      )}
      {controls}
    </li>
  )
}

export function CategoryResults({
  files,
  source,
  actions,
  showPools,
  grid,
  tiles,
  timeline,
  sort,
  changeSort,
  children,
}: Props) {
  const [hidden, setHidden] = useState(new Set<string>())

  const remote = source && source !== 'my_drive'
  const emails = new Map(
    source === 'unlinked' ? actions.accounts.map((a) => [a.id, a.account_email] as const) : []
  )
  const available = remote
    ? []
    : files.filter(
        (file) =>
          actions.byAccount.has(file.account_id) &&
          !externalSource(file) &&
          !file.unlinked &&
          !file.shortcut &&
          !file.read_only &&
          file.type === 'file' &&
          !!file.name.trim() &&
          !/[/\\]|^\.{1,2}$/.test(file.name)
      )
  const editable = new Set(available)
  const enabled = (file: CategoryEntry) =>
    editable.has(file) || (actions.byAccount.has(file.account_id) && externalReadable(file))
  const ordered = tiles
    ? [...files.filter(enabled), ...files.filter((file) => !enabled(file))]
    : files
  const selection = usePoolSelection(ordered, actions.wsId, (file) => entryKey(file))
  const tools = (
    <div key="preview-tools" className="contents">
      <PreviewHost actions={actions} selection={selection} />
      <GalleryBatch actions={actions} selection={selection} />
    </div>
  )
  if (!files.length)
    return (
      <>
        {children}
        {tools}
      </>
    )
  const item = (file: CategoryEntry) => (
    <CategoryItem
      key={entryKey(file)}
      file={file}
      source={source}
      email={emails.get(file.account_id)}
      files={available}
      enabled={enabled(file)}
      grid={grid}
      actions={actions}
      showPools={showPools}
      hidden={hidden}
    />
  )
  if (tiles)
    return (
      <>
        <CategoryTiles
          files={ordered}
          selection={selection}
          available={ordered.filter(enabled)}
          enabled={enabled}
          actions={actions}
        />
        {children}
        {tools}
        <Files701Panel files={actions.files} />
      </>
    )
  const groups = new Map<string, CategoryEntry[]>()
  if (grid)
    for (const file of files) {
      const label = timeline ? categoryDay(file.last_modified) : ''
      if (!groups.has(label)) groups.set(label, [])
      groups.get(label)!.push(file)
    }
  function heading(field: SortField) {
    const Arrow = sort.direction === 'asc' ? IconArrowUp : IconArrowDown
    return (
      <button
        type="button"
        className={cn(
          'flex cursor-pointer items-center gap-1 capitalize hover:text-primary',
          field === 'size' && 'justify-end',
          field === 'modified' && (remote ? '@min-[64rem]:pl-6' : '@min-[64rem]:pl-12')
        )}
        onClick={() => changeSort(field)}
      >
        {field}
        {sort.field === field && (
          <Arrow
            aria-label={sort.direction === 'asc' ? 'Ascending' : 'Descending'}
            className="size-4 text-primary"
          />
        )}
      </button>
    )
  }
  const widths = [
    'minmax(0,1fr)',
    !hidden.has('Account') && (remote ? '13.5%' : '14.5%'),
    !hidden.has('Location') && (source === 'unlinked' ? '20%' : '16%'),
    !hidden.has('Size') && '8%',
    !hidden.has('Modified') && (remote ? '12%' : '16%'),
    remote ? '184px' : 'calc(3 * var(--action-size) + 8px)',
  ]
    .filter(Boolean)
    .join(' ')
  return (
    <>
      {grid ? (
        <div className="space-y-4">
          {[...groups].map(([label, items]) => (
            <section key={label}>
              {label && (
                <h2 className="mb-2 flex items-baseline gap-2.5 text-base font-extrabold">
                  {label}
                  <span className="text-[13px] font-normal text-muted-foreground">
                    {items.length} {items.length === 1 ? 'item' : 'items'}
                  </span>
                </h2>
              )}
              <ul className="grid grid-cols-1 gap-[18px] @min-[20rem]:grid-cols-2 @min-[45rem]:grid-cols-3 @min-[64rem]:grid-cols-4">
                {items.map(item)}
              </ul>
            </section>
          ))}
          {children}
        </div>
      ) : (
        <div
          className="overflow-hidden rounded-2xl border"
          style={{ '--columns': widths } as React.CSSProperties}
        >
          <div
            className={cn(
              layout,
              'hidden min-h-10 bg-muted/60 text-[13px] font-extrabold text-muted-foreground'
            )}
          >
            {heading('name')}
            {!hidden.has('Account') && (
              <span>{source === 'shared_with_me' ? 'Shared with' : 'Account'}</span>
            )}
            {!hidden.has('Location') && <span>{source ? detailTitle[source] : 'Location'}</span>}
            {!hidden.has('Size') && heading('size')}
            {!hidden.has('Modified') && heading('modified')}
            {remote ? (
              <span className="text-right">Actions</span>
            ) : (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    className="ml-auto"
                    variant="ghost"
                    size="icon"
                    aria-label="Choose columns"
                  >
                    <IconColumns />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {columns.map((label) => (
                    <DropdownMenuCheckboxItem
                      key={label}
                      checked={!hidden.has(label)}
                      onSelect={(e) => e.preventDefault()}
                      onCheckedChange={(checked) => {
                        const next = new Set(hidden)
                        if (checked) next.delete(label)
                        else next.add(label)
                        setHidden(next)
                      }}
                    >
                      {label}
                    </DropdownMenuCheckboxItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
          <ul className="has-[+div:not(:empty)]:border-b">{files.map(item)}</ul>
          {children}
          {source === 'unlinked' && (
            <div className="border-t px-[18px] py-4 text-muted-foreground">
              {files.length} {files.length === 1 ? 'file' : 'files'} <span aria-hidden> · </span>{' '}
              {formatBytes(files.reduce((sum, file) => sum + file.size, 0))}
            </div>
          )}
        </div>
      )}
      {tools}
      <Files701Panel files={actions.files} />
    </>
  )
}
