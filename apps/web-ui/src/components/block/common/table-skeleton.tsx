import { Skeleton } from '@cloudrive/shared/ui'

/** Loading rows inside a SectionCardPanel, the shape every table uses. */
export default function TableSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-2 p-4" role="status" aria-busy>
      <span className="sr-only">Loading…</span>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  )
}
