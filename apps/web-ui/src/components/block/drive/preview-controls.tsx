import type { ComponentProps, Ref } from 'react'

import { formatBytes } from '@cloudrive/shared/lib'
import { IconChevronLeft, IconChevronRight, IconX, type TablerIcon } from '@tabler/icons-react'

import type { DriveEntry } from '@/lib/api/services/types/s3'

import { AccountIdentity } from '@/components/layout/account-identity'
import { accountName } from '@/components/layout/account-name'

export function Tool({
  icon: Icon,
  label,
  ...props
}: ComponentProps<'button'> & {
  icon: TablerIcon
  label: string
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      className="motion-safe:aria-busy:[&_svg]:animate-spin inline-flex size-[40px] shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors enabled:cursor-pointer enabled:hover:bg-muted enabled:hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-35 aria-disabled:opacity-35 aria-disabled:cursor-default aria-expanded:bg-primary/10 aria-expanded:text-primary"
      {...props}
    >
      <Icon aria-hidden size={20} stroke={1.75} />
    </button>
  )
}

export type Navigation = {
  index: number
  total: number
  move: (by: -1 | 1) => void
}

export function Pager({ index, total, move }: Navigation) {
  return (
    <div role="group" aria-label="File navigation" className="flex items-center justify-center">
      <Tool
        label="Previous file"
        icon={IconChevronLeft}
        aria-disabled={index <= 0}
        onClick={() => index > 0 && move(-1)}
      />
      <span className="min-w-0 px-1 text-center text-sm tabular-nums">
        {index + 1} <span className="text-muted-foreground">/ {total}</span>
      </span>
      <Tool
        label="Next file"
        icon={IconChevronRight}
        aria-disabled={index + 1 >= total}
        onClick={() => index + 1 < total && move(1)}
      />
    </div>
  )
}

// A converted document may be served as PDF or text. Only override the listing for raster images.
export function typeLabel(file: DriveEntry, previewType?: string) {
  if (previewType?.startsWith('image/')) return previewType
  const mime = file.content_type?.split(';')[0].trim()
  if (mime && mime !== 'application/octet-stream') return mime
  const suffix = /.+\.([a-z0-9]{1,12})$/i.exec(file.name)?.[1]
  return suffix ? suffix.toUpperCase() + ' file' : 'File'
}

export function Details({
  brand,
  file,
  close,
  closeRef,
}: {
  file: DriveEntry
  close: () => void
  brand?: string
  closeRef: Ref<HTMLButtonElement>
}) {
  const date = new Date(file.last_modified)
  const fields = {
    'Storage account': file.account_name && (
      <AccountIdentity
        wrap
        name={accountName(file.account_name, undefined, file.provider_slug)}
        brand={brand}
        slug={file.provider_slug}
      />
    ),
    Owner: file.owner,
    Size: file.size > 0 ? formatBytes(file.size) : 'Unknown or empty',
    Modified:
      date.getFullYear() > 1
        ? date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
        : 'Unknown',
    Location: file.prefix,
  }
  return (
    <aside
      aria-label="File details"
      className="scrollbar-seamless absolute inset-x-0 bottom-0 z-10 max-h-[80%] overflow-auto rounded-t-2xl border-t bg-background shadow-xl md:static md:max-h-none md:w-72 md:shrink-0 md:rounded-none md:border-t-0 md:border-l md:shadow-none"
    >
      <div className="sticky top-0 flex items-center justify-between border-b bg-background py-2 pr-3 pl-5">
        <h3 className="font-semibold">File details</h3>
        <Tool ref={closeRef} icon={IconX} label="Close details" onClick={close} />
      </div>
      <dl className="grid gap-5 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-sm wrap-anywhere">
        {Object.entries(fields).map(
          ([label, value]) =>
            value && (
              <div key={label}>
                <dt className="mb-1 text-xs text-muted-foreground">{label}</dt>
                <dd>{value}</dd>
              </div>
            )
        )}
      </dl>
    </aside>
  )
}
