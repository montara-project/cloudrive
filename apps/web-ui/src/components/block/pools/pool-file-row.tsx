import { formatBytes } from '@cloudrive/shared/lib'
import {
  Button,
  Checkbox,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Spinner,
} from '@cloudrive/shared/ui'
import {
  IconDots,
  IconDownload,
  IconExternalLink,
  IconEye,
  IconFolder,
  IconFolderShare,
  IconPencil,
  IconTags,
  IconTrash,
  IconUsers,
} from '@tabler/icons-react'

import type { PoolFile } from '@/lib/api/models/pools'

import FileIcon from '../dashboard/file-icon'
import { EmptyBadge, GoogleAccount } from '../drive/shared-controls'
import { poolDriveUrl, poolPreviewFormat } from './pool-model'
import { poolTime } from './pool-time'

export const fileColumns =
  'min-w-0 items-center gap-x-2 px-3 @min-[37rem]:text-[13px] @min-[48rem]:text-sm @min-[48rem]:gap-x-3 @min-[48rem]:px-4 @min-[37rem]:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)_3.5rem_5.5rem_3.75rem_4.25rem] @min-[48rem]:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(3.5rem,0.6fr)_minmax(6.5rem,0.8fr)_5rem_4.5rem]'

type RowProps = {
  file: PoolFile
  /** Show the Cloudrive upload time in place of the modified time. */
  showUploaded: boolean
  names: Map<string, string>
  emails: Map<string, string | null>
  downloading: boolean
  canWrite: boolean
  selected: boolean
  /** `range` extends the selection from the last clicked row. */
  onSelect: (range: boolean) => void
  open: () => void
  onPreview: () => void
  onDownload: () => void
  onRename: () => void
  onMove: () => void
  /** Missing when no connected account can open the file. */
  onCollect?: () => void
  onTrash: () => void
}

export function FileRow({
  file,
  showUploaded,
  names,
  emails,
  downloading,
  canWrite,
  selected,
  onSelect,
  open,
  onPreview,
  onDownload,
  onRename,
  onMove,
  onCollect,
  onTrash,
}: RowProps) {
  const owner = file.owner
    ? (file.owner.account_id && names.get(file.owner.account_id)) ||
      file.owner.email ||
      file.owner.name
    : 'Unknown'
  const access = file.account_ids.filter((id) => names.has(id))
  const canDownload = !file.is_folder && poolPreviewFormat(file).download

  return (
    <li
      data-pool-file={file.id}
      className={
        fileColumns +
        (selected ? ' bg-primary/10' : '') +
        ' group grid grid-cols-[minmax(0,1fr)_auto_2.75rem] gap-y-0.5 py-2 transition-colors hover:bg-primary/5 focus-within:bg-primary/5 @min-[37rem]:min-h-[46px] @min-[37rem]:py-0'
      }
    >
      <div className="col-span-2 flex min-w-0 items-center gap-2.5 @min-[37rem]:col-span-1">
        {canWrite && (
          <Checkbox
            size="sm"
            className="relative after:absolute after:-inset-3 @min-[37rem]:after:-inset-1.5"
            aria-label={`Select ${file.name}`}
            checked={selected}
            onClick={(event) => onSelect(event.shiftKey)}
          />
        )}
        <button
          type="button"
          aria-label={(file.is_folder ? 'Open folder ' : 'Preview ') + file.name}
          onClick={file.is_folder ? open : onPreview}
          className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left font-bold hover:text-primary focus-visible:ring-2"
        >
          {file.is_folder ? (
            <span className="grid size-[30px] shrink-0 place-items-center rounded-lg bg-primary/10">
              <IconFolder className="size-4.5 text-primary" />
            </span>
          ) : (
            <FileIcon
              className={
                'size-[30px] ' +
                (file.mime_type.startsWith('image/')
                  ? 'bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-200'
                  : file.mime_type.startsWith('video/')
                    ? 'bg-violet-50 text-violet-600 dark:bg-violet-950 dark:text-violet-300'
                    : '')
              }
              fileName={file.name}
              contentType={file.mime_type}
            />
          )}
          <span className="truncate" title={file.name}>
            {file.name}
          </span>
          {file.is_folder && file.empty_subtree && <EmptyBadge />}
        </button>
      </div>
      <div className="flex min-w-0 items-center gap-2 font-bold" title={owner}>
        <GoogleAccount />
        <span className="truncate">
          <span className="sr-only">Owner </span>
          {owner || 'Unknown'}
        </span>
      </div>
      <div className="col-span-2 row-span-2 justify-self-end @min-[37rem]:col-span-1 @min-[37rem]:row-span-1 @min-[37rem]:justify-self-start">
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={`View access for ${file.name}, ${access.length} accounts`}
              className="flex min-h-9 max-md:min-h-11 max-md:min-w-11 cursor-pointer items-center rounded-lg text-muted-foreground hover:text-primary focus:text-primary focus-visible:ring-2"
            >
              <span className="inline-flex items-center gap-1.5 font-bold tabular-nums">
                <IconUsers className="size-4" />
                {access.length}
              </span>
            </button>
          </PopoverTrigger>
          <PopoverContent
            aria-label="File access"
            align="end"
            className="w-80 max-w-[calc(100vw-2rem)] p-0"
          >
            <div className="border-b px-4 py-3">
              <p className="text-sm font-semibold">
                Visible to {access.length} {access.length === 1 ? 'account' : 'accounts'}
              </p>
              <p className="truncate text-xs text-muted-foreground">{file.name}</p>
            </div>
            <ul className="max-h-[min(16rem,45vh)] divide-y overflow-y-auto px-4 text-sm">
              {access.map((id) => (
                <li key={id} className="py-2 wrap-anywhere">
                  {names.get(id)}
                  {emails.get(id) !== names.get(id) && (
                    <p className="text-muted-foreground text-xs">{emails.get(id)}</p>
                  )}
                </li>
              ))}
            </ul>
          </PopoverContent>
        </Popover>
      </div>
      <div className="flex flex-wrap gap-2 text-muted-foreground tabular-nums @min-[37rem]:contents">
        <span>
          <span className={showUploaded ? '@min-[37rem]:sr-only' : 'sr-only'}>
            {showUploaded ? 'Uploaded ' : 'Modified '}
          </span>
          {poolTime(showUploaded ? file.uploaded_at : file.modified_at, 'files')}
        </span>
        <span className="text-right">
          {file.is_folder ? (
            <span className="hidden @min-[37rem]:inline">—</span>
          ) : file.size_bytes === null ? (
            'Google file'
          ) : (
            formatBytes(file.size_bytes)
          )}
        </span>
      </div>
      <div className="col-start-3 row-start-1 flex justify-end @min-[37rem]:col-start-auto @min-[37rem]:row-start-auto">
        {canDownload && (
          <Button
            variant="ghost"
            size="icon"
            title="Download"
            className="hidden @min-[37rem]:flex size-8 [@media(hover:hover)]:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
            aria-label={`Download ${file.name}`}
            disabled={downloading}
            onClick={onDownload}
          >
            {downloading ? <Spinner /> : <IconDownload />}
          </Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-11 @min-[37rem]:size-8"
              title="More actions"
              aria-label={`Actions for ${file.name}`}
            >
              <IconDots className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {!file.is_folder && (
              <DropdownMenuItem onSelect={onPreview}>
                <IconEye className="size-4" />
                Preview
              </DropdownMenuItem>
            )}
            {canDownload && (
              <DropdownMenuItem disabled={downloading} onSelect={onDownload}>
                {downloading ? <Spinner /> : <IconDownload className="size-4" />}
                Download
              </DropdownMenuItem>
            )}
            <DropdownMenuItem asChild>
              <a href={poolDriveUrl(file.id)} target="_blank" rel="noopener noreferrer">
                <IconExternalLink className="size-4" />
                Open in Google Drive
              </a>
            </DropdownMenuItem>
            {onCollect && (
              <DropdownMenuItem onSelect={onCollect}>
                <IconTags className="size-4" />
                Add to collection
              </DropdownMenuItem>
            )}
            {canWrite && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={onRename}>
                  <IconPencil className="size-4" />
                  Rename
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={onMove}>
                  <IconFolderShare className="size-4" />
                  Move
                </DropdownMenuItem>
                <DropdownMenuItem variant="destructive" onSelect={onTrash}>
                  <IconTrash className="size-4" />
                  Move to Trash
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </li>
  )
}
