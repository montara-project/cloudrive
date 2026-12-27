import { formatBytes } from '@cloudrive/shared/lib'
import { Skeleton } from '@cloudrive/shared/ui'
import { Link } from '@tanstack/react-router'

import { useStorageUsage } from '@/hooks/use-storage-usage'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'

export default function DataStorageCard() {
  const { wsId } = useWorkspaceContext()
  const { used, total, hasUsage, isLoading, isQuotaLoading } = useStorageUsage(wsId)

  return (
    <section className="rounded-xl border bg-card wrap-anywhere px-2 sm:px-5 py-4 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold tracking-tight">Data Storage</h2>
        <Link to="/storage" className="text-sm font-medium text-primary hover:underline">
          Manage storage
        </Link>
      </div>
      <div className="mt-3 text-sm text-muted-foreground">
        {isLoading || isQuotaLoading ? (
          <div role="status">
            <span className="sr-only">Loading storage usage…</span>
            <Skeleton className="mb-3 h-3 rounded-full" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        ) : hasUsage ? (
          <>
            <div className="mb-3 h-3 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary"
                style={{ width: `${Math.min(100, (used / total) * 100)}%` }}
              />
            </div>
            <span className="font-medium tabular-nums text-foreground">
              {formatBytes(used)} of {formatBytes(total)} used
            </span>{' '}
            across accounts reporting quota.
          </>
        ) : (
          'No storage quota available.'
        )}
      </div>
    </section>
  )
}
