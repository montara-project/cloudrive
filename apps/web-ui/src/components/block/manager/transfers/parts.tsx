import { axiosErrorMessage } from '@cloudrive/shared/lib'
import {
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@cloudrive/shared/ui'
import { IconChevronLeft, IconChevronRight } from '@tabler/icons-react'
import { useState, type RefObject } from 'react'

import { isDenied } from '@/components/block/pools/pool-parts'

export function Problem({ error, retry }: { error: unknown; retry: () => void }) {
  if (isDenied(error))
    return (
      <p role="alert" className="p-3 text-sm">
        Only organization owners and admins can transfer files.
      </p>
    )
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2 p-3 text-sm">
      <span className="min-w-0 wrap-anywhere">{axiosErrorMessage(error)}</span>
      <Button type="button" size="sm" variant="outline" onClick={retry}>
        Try again
      </Button>
    </div>
  )
}

/** Cursor paging that keeps one page on screen. The server gives no total, so none is shown. */
export function usePages() {
  const [cursors, setCursors] = useState<string[]>([])
  return {
    cursor: cursors.at(-1) ?? '',
    page: cursors.length + 1,
    reset: () => setCursors([]),
    previous: () => setCursors(cursors.slice(0, -1)),
    next: (cursor: string) => setCursors([...cursors, cursor]),
  }
}

export function Pager({
  label,
  top,
  pages,
  next,
  loading,
}: {
  label: string
  /** Scrolled into view when the page changes. */
  top: RefObject<HTMLElement | null>
  pages: ReturnType<typeof usePages>
  next?: string
  /** The rows still belong to the page before, and so does `next`. */
  loading: boolean
}) {
  if (pages.page === 1 && !next) return null
  const show = (turn: () => void) => {
    turn()
    top.current?.scrollIntoView({ block: 'nearest' })
  }
  return (
    <nav aria-label={label} className="flex items-center justify-between gap-2 text-sm">
      <span role="status" className="text-muted-foreground">
        Page {pages.page.toLocaleString()}
      </span>
      <div className="flex gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={pages.page === 1}
          onClick={() => show(pages.previous)}
        >
          <IconChevronLeft /> Previous
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={!next}
          onClick={() => next && !loading && show(() => pages.next(next))}
        >
          Next <IconChevronRight />
        </Button>
      </div>
    </nav>
  )
}

export function Choice({
  label,
  value,
  options,
  onChange,
  disabled,
  placeholder,
  className,
}: {
  label: string
  value: string
  options: { value: string; label: string }[]
  onChange: (value: string) => void
  disabled?: boolean
  placeholder?: string
  className?: string
}) {
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled} indicatorPosition="right">
      <SelectTrigger size="sm" aria-label={label} className={className ?? 'w-auto min-w-28'}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
