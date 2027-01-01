import { formatBytes } from '@cloudrive/shared/lib'
import {
  Input,
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@cloudrive/shared/ui'
import { IconFile, IconFolder, IconSearch, IconSortDescending } from '@tabler/icons-react'

import type { DriveEntry } from '@/lib/api/services/types/s3'

import FileIcon from '../dashboard/file-icon'

export function TrashIcon({ item }: { item: DriveEntry }) {
  return item.type === 'folder' ? (
    <span className="grid size-[30px] shrink-0 place-items-center rounded-lg bg-blue-100 text-blue-600 dark:bg-blue-950 dark:text-blue-300">
      <IconFolder size={20} />
    </span>
  ) : (
    <FileIcon className="size-[30px]" fileName={item.name} contentType={item.content_type} />
  )
}
export function locationName(item: DriveEntry) {
  return item.unlinked ? 'Unknown location' : item.prefix?.replace(/\/$/, '') || 'My Drive'
}
export function countLabel(n: number, unit = 'item') {
  return n + ' ' + unit + (n === 1 ? '' : 's')
}
export function summary(entries: DriveEntry[], size = false) {
  const files = entries.filter((e) => e.type === 'file')
  const folders = entries.length - files.length
  return [
    files.length &&
      countLabel(files.length, 'file') +
        (size ? ' (' + formatBytes(files.reduce((sum, e) => sum + e.size, 0)) + ')' : ''),
    folders && countLabel(folders, 'folder'),
  ]
    .filter(Boolean)
    .join(' and ')
}

/** Google reports no size for folders, so their contents are named instead of guessed. */
export function reclaimable(entries: DriveEntry[]) {
  const folders = entries.some((e) => e.type === 'folder')
  const bytes = entries.reduce((sum, e) => sum + (e.type === 'file' ? e.size : 0), 0)
  return formatBytes(bytes) + ' reclaimable' + (folders ? ' plus folder contents' : '')
}

export function Search({
  label,
  onChange,
  value,
}: {
  label: string
  onChange: (v: string) => void
  value: string
}) {
  return (
    <div className="relative flex min-w-0 flex-1 items-center">
      <IconSearch size={17} className="absolute left-3 text-muted-foreground" />
      <Input
        type="search"
        aria-label={label}
        placeholder={label}
        className="h-10 rounded-[10px] pl-10 shadow-none border-border"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  )
}

export function TrashSelect({
  label,
  value,
  options,
  change,
}: {
  label: string
  value: string
  options: string[]
  change: (v: string) => void
}) {
  const sort = label === 'Sort by'
  const Icon = sort ? IconSortDescending : IconFile
  return (
    <Select value={value || 'all'} onValueChange={(v) => change(v === 'all' ? '' : v)}>
      <SelectTrigger
        aria-label={label}
        className={
          'h-10 w-auto rounded-[10px] border-border font-bold shadow-none ' +
          (sort ? 'ml-auto' : '')
        }
      >
        <Icon size={16} className="@max-lg:hidden" />
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((t) => (
          <SelectItem key={t} value={t || 'all'}>
            {!t ? label : t === 'pdf' ? 'PDF' : t[0].toUpperCase() + t.slice(1)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
