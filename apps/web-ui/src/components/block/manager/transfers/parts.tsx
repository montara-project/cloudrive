import { axiosErrorMessage } from '@cloudrive/shared/lib'
import {
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@cloudrive/shared/ui'
import { IconChevronLeft, IconChevronRight } from '@tabler/icons-react'
import { useState, type ComponentProps, type ReactNode, type RefObject } from 'react'

import { PageError, type StatusSize } from '@/components/block/common/page-status'
import { isDenied } from '@/components/block/pools/pool-parts'

export function Problem({
  error,
  retry,
  size,
}: {
  error: unknown
  retry: () => void
  /** Set it to center the message in an otherwise empty page or section. */
  size?: StatusSize
}) {
  const denied = isDenied(error)
  const message = denied
    ? 'Only organization owners and admins can transfer files.'
    : axiosErrorMessage(error)
  if (size) return <PageError message={message} retry={denied ? undefined : retry} size={size} />
  if (denied)
    return (
      <p role="alert" className="p-3 text-sm">
        {message}
      </p>
    )
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2 p-3 text-sm">
      <span className="min-w-0 wrap-anywhere">{message}</span>
      <Button type="button" size="sm" variant="outline" onClick={retry}>
        Try again
      </Button>
    </div>
  )
}

/** A row action. `name` tells screen readers which row it belongs to. */
export function IconAction({
  label,
  name,
  ...props
}: ComponentProps<typeof Button> & { label: string; name: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          size="icon"
          variant="ghost"
          className="size-7 max-sm:size-11 pointer-coarse:size-11"
          aria-label={`${label}, ${name}`}
          {...props}
        />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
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
    <nav
      aria-label={label}
      className="flex items-center justify-end gap-2 text-[13px] font-bold text-muted-foreground"
    >
      <span role="status">Page {pages.page.toLocaleString()}</span>
      <Button
        size="xs"
        mode="icon"
        variant="outline"
        className="max-sm:size-8 border-border"
        aria-label="Previous page"
        disabled={pages.page === 1}
        onClick={() => show(pages.previous)}
      >
        <IconChevronLeft className="size-3.5" />
      </Button>
      <Button
        size="xs"
        mode="icon"
        variant="outline"
        className="max-sm:size-8 border-border"
        aria-label="Next page"
        disabled={!next}
        onClick={() => next && !loading && show(() => pages.next(next))}
      >
        <IconChevronRight className="size-3.5" />
      </Button>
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
  icon,
}: {
  label: string
  value: string
  options: { value: string; label: string }[]
  onChange: (value: string) => void
  disabled?: boolean
  placeholder?: string
  className?: string
  /** Stands for the label, which then shows as a tooltip. */
  icon?: ReactNode
}) {
  const trigger = (
    <SelectTrigger size="sm" aria-label={label} className={className ?? 'w-auto min-w-28'}>
      {icon}
      <SelectValue placeholder={placeholder} />
    </SelectTrigger>
  )
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled} indicatorPosition="right">
      {icon ? (
        <Tooltip>
          <TooltipTrigger asChild>{trigger}</TooltipTrigger>
          <TooltipContent>{label}</TooltipContent>
        </Tooltip>
      ) : (
        trigger
      )}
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
