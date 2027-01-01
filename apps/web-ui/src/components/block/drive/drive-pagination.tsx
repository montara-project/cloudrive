import { BusyLabel, Button } from '@cloudrive/shared/ui'
import { IconChevronLeft, IconChevronRight } from '@tabler/icons-react'

import { DriveQuota } from './drive-destination'
import { pageSize as defaultSize } from './drive-display'

export function DrivePagination({
  page,
  start,
  end,
  count,
  total,
  searching,
  pageSize = defaultSize,
  label,
  account,
  go,
  loadMore,
  loading,
  busy,
}: {
  page: number
  start: number
  end: number
  count: number
  total: number
  searching: boolean
  pageSize?: number
  label?: string
  account: string
  go: (page: number) => void
  loadMore?: () => Promise<boolean>
  loading: boolean
  busy: boolean
}) {
  return (
    <div
      className="flex shrink-0 flex-wrap items-center gap-2 border-t px-2 md:px-[18px] min-h-[49px] text-[13px] text-muted-foreground tabular-nums max-sm:gap-1"
      role="status"
    >
      {count ? start + 1 + '–' + end + ' of ' : ''}
      {total.toLocaleString()} {label ?? (searching ? 'results' : 'items')}
      {account && <DriveQuota account={account} />}
      {loadMore && (
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={loadMore}
          title="Filters, grouping and sorting apply to loaded items."
        >
          {loading ? <BusyLabel>Loading…</BusyLabel> : 'Load more'}
        </Button>
      )}
      <span className="ml-auto font-bold">
        <span className="hidden sm:inline">
          Page {page + 1} of {Math.max(1, Math.ceil(total / pageSize))}
        </span>
      </span>
      <Button
        size="xs"
        mode="icon"
        variant="outline"
        className="max-sm:size-8"
        aria-label="Previous page"
        disabled={!page}
        onClick={() => go(page - 1)}
      >
        <IconChevronLeft className="size-3.5" />
      </Button>
      <Button
        size="xs"
        mode="icon"
        variant="outline"
        className="max-sm:size-8"
        aria-label="Next page"
        disabled={end >= count && (!loadMore || busy)}
        onClick={async () => {
          // Fill a partial page before advancing across a provider batch boundary.
          if (end >= count && loadMore && (!(await loadMore()) || end - start < pageSize)) return
          go(page + 1)
        }}
      >
        <IconChevronRight className="size-3.5" />
      </Button>
    </div>
  )
}
