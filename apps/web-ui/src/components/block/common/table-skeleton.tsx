import { LoadingRows } from '@cloudrive/shared/ui'

export default function TableSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <LoadingRows count={rows} label="Loading rows…" className="@container space-y-2 p-4" details />
  )
}
