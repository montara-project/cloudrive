import { BusyLabel, Skeleton } from '@cloudrive/shared/ui'
import { IconPhoto } from '@tabler/icons-react'

export function PreviewLoading({
  kind,
  message = 'Loading preview…',
}: {
  kind?: string
  message?: string
}) {
  if (kind === 'pdf') {
    return (
      <div className="flex h-full flex-col">
        <PDFControls />
        <div className="relative min-h-0 flex-1">
          <PDFPageLoading page={1} />
        </div>
      </div>
    )
  }
  if (kind === 'image') {
    return (
      <div className="absolute inset-0 grid place-items-center p-3">
        <Skeleton className="grid h-3/4 min-h-min w-4/5 py-2 max-w-[52rem] place-content-center justify-items-center gap-1 rounded-xl text-center text-sm text-balance">
          <IconPhoto aria-hidden className="size-7 text-muted-foreground" />
          <span role="status">Loading image…</span>
        </Skeleton>
      </div>
    )
  }
  return (
    <div className="grid h-full place-items-center text-sm">
      <BusyLabel>{message}</BusyLabel>
    </div>
  )
}

export function PDFControls({
  page = 1,
  total,
  zoom = 100,
  setPage,
  setZoom,
}: {
  page?: number
  total?: number
  zoom?: number
  setPage?: (page: number) => void
  setZoom?: (zoom: number) => void
}) {
  return (
    <div className="flex max-h-[48%] shrink-0 flex-wrap items-center justify-center gap-1 overflow-auto border-b bg-background p-1 text-sm tabular-nums">
      <div className="flex flex-wrap items-center justify-center">
        <button aria-label="Previous page" disabled={page <= 1} onClick={() => setPage?.(page - 1)}>
          ‹
        </button>
        <span>
          Page {page}/{total ?? '…'}
        </span>
        <button
          aria-label="Next page"
          disabled={!total || page >= total}
          onClick={() => setPage?.(page + 1)}
        >
          ›
        </button>
      </div>
      <div className="flex items-center">
        <button
          disabled={!setZoom || zoom <= 25}
          aria-label="Zoom out"
          onClick={() => setZoom?.(Math.max(25, zoom - 25))}
        >
          −
        </button>
        {zoom}%
        <button
          disabled={!setZoom || zoom >= 300}
          aria-label="Zoom in"
          onClick={() => setZoom?.(Math.min(300, zoom + 25))}
        >
          +
        </button>
      </div>
    </div>
  )
}

export function PDFPageLoading({ page }: { page: number }) {
  return (
    <div className="absolute inset-0 overflow-hidden px-2 pt-3">
      <div className="mx-auto flex aspect-[1/1.414] w-full max-w-[48rem] flex-col gap-3 rounded-sm border bg-card p-[8%] shadow-sm">
        <Skeleton className="mb-3 h-5 w-1/2" />
        {Array.from({ length: 12 }, (_, i) => (
          <Skeleton key={i} className={i % 4 === 3 ? 'mb-4 h-3 w-2/3' : 'h-3'} />
        ))}
      </div>
      <div className="absolute inset-0 grid place-items-center px-2 text-center text-balance">
        <div className="flex rounded-xl border bg-background px-3 py-2 text-sm shadow-sm">
          <BusyLabel>Loading page {page}…</BusyLabel>
        </div>
      </div>
    </div>
  )
}
