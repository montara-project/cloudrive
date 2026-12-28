import { formatBytes } from '@cloudrive/shared/lib'
import { hrefToLocation } from '@cloudrive/shared/lib'
import { Skeleton } from '@cloudrive/shared/ui'
import { IconDatabase } from '@tabler/icons-react'
import { Link } from '@tanstack/react-router'

import { useStorageUsage } from '@/hooks/use-storage-usage'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'

export default function NavStorageCard() {
  const { wsId, orgId } = useWorkspaceContext()
  const { isLoading, used, total, hasUsage } = useStorageUsage(wsId ?? undefined)

  if (!wsId) return null

  const percent = total > 0 ? Math.min(100, used / total) : 0
  const params = new URLSearchParams()
  if (orgId) params.set('org', orgId)
  params.set('ws', wsId)
  const href = `/storage?${params.toString()}`

  return (
    <Link
      {...hrefToLocation(href)}
      className="block rounded-lg px-2 py-2 text-xs text-muted-foreground hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="flex items-center gap-2 font-medium text-foreground">
        <IconDatabase className="size-4" />
        Storage
        {hasUsage && !isLoading && (
          <span className="ms-auto tabular-nums">{Math.round(percent)}% used</span>
        )}
      </span>
      {isLoading ? (
        <Skeleton className="mt-2 h-3" />
      ) : hasUsage ? (
        <>
          <span aria-hidden className="my-2 block h-1 overflow-hidden rounded-full bg-primary/10">
            <span className="block h-full bg-primary" style={{ width: percent + '%' }} />
          </span>
          <span className="tabular-nums">
            {formatBytes(Math.max(0, total - used))} free of {formatBytes(total)}
          </span>
        </>
      ) : (
        <span className="mt-1 block">View storage accounts</span>
      )}
    </Link>
  )
}
