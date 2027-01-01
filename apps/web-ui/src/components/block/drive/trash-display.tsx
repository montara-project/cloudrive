import { formatBytes } from '@cloudrive/shared/lib'
import {
  Input,
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
  Skeleton,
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

export const trashRow =
  'grid grid-cols-[1rem_minmax(0,1fr)_auto] items-center gap-2 px-3 @2xl:grid-cols-[1.4rem_minmax(0,1.5fr)_minmax(0,1fr)_5rem_7rem_10rem] @2xl:gap-3 @2xl:px-4'

export function TrashRowsSkeleton({
  label = 'Loading items…',
  count = 6,
}: {
  label?: string
  count?: number
}) {
  return (
    <div>
      <span role="status" className="sr-only">
        {label}
      </span>
      <div aria-hidden className="flex flex-wrap items-center gap-2 px-4 pb-4">
        <Skeleton className="h-10 w-full rounded-[10px] @xl:w-[36%]" />
        <Skeleton className="h-10 w-28 rounded-[10px]" />
        <Skeleton className="ml-auto h-10 w-32 rounded-[10px]" />
      </div>
      <div aria-hidden className={trashRow + ' min-h-10 bg-muted/50'}>
        <Skeleton className="size-4 rounded-[4px]" />
        <Skeleton className="h-3.5 w-12" />
        <Skeleton className="h-3.5 w-28 @max-2xl:hidden" />
        <Skeleton className="h-3.5 w-10 justify-self-end @max-2xl:hidden" />
        <Skeleton className="h-3.5 w-16 @max-2xl:hidden" />
        <Skeleton className="h-3.5 w-14 justify-self-end" />
      </div>
      <ul aria-hidden>
        {Array.from({ length: count }, (_, i) => (
          <li key={i} className={trashRow + ' min-h-[50px] border-t py-2'}>
            <Skeleton className="size-4 rounded-[4px]" />
            <div className="flex min-w-0 items-center gap-2">
              <Skeleton className="size-[30px] shrink-0 rounded-lg" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <Skeleton className={i % 2 ? 'h-3.5 w-2/3' : 'h-3.5 w-4/5'} />
                <Skeleton className="h-3 w-1/2 @2xl:hidden" />
              </div>
            </div>
            <Skeleton
              className={i % 2 ? 'h-3.5 w-2/3 @max-2xl:hidden' : 'h-3.5 w-1/2 @max-2xl:hidden'}
            />
            <Skeleton className="h-3.5 w-12 justify-self-end @max-2xl:hidden" />
            <Skeleton className="h-3.5 w-20 @max-2xl:hidden" />
            <div className="flex justify-end gap-1.5">
              <Skeleton className="h-8 w-8 rounded-lg @md:w-20" />
              <Skeleton className="size-8 rounded-lg" />
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function TrashPageSkeleton({ label = 'Loading accounts…' }: { label?: string }) {
  return (
    <>
      <Skeleton aria-hidden className="h-11 w-full rounded-xl" />
      <section className="@container min-w-0 flex-1 rounded-2xl border">
        <div aria-hidden className="flex flex-wrap items-center gap-3 p-4">
          <Skeleton className="size-5 shrink-0 rounded-md" />
          <Skeleton className="h-5 w-44 rounded-md" />
          <Skeleton className="h-4 w-28 rounded-md" />
        </div>
        <TrashRowsSkeleton label={label} />
      </section>
    </>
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
