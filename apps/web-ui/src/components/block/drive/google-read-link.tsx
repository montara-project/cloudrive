import { hrefToLocation } from '@cloudrive/shared/lib'
import { Link } from '@tanstack/react-router'

import type { DriveEntry } from '@/lib/api/services/types/s3'

import { useWorkspaceContext } from '@/hooks/use-workspace-context'

export function GoogleReadLink({
  entry,
  parent = '',
  shared = false,
}: {
  entry: DriveEntry
  parent?: string
  shared?: boolean
}) {
  const { orgId, wsId } = useWorkspaceContext()
  const trail = parent ? parent + '.' + entry.id : entry.id
  return (
    <Link
      {...hrefToLocation(readHref(orgId, wsId, entry.account_id, trail, shared))}
      className={
        shared
          ? 'block text-base font-medium wrap-anywhere hover:underline focus-visible:underline @sm:text-sm'
          : 'block truncate font-medium hover:underline focus-visible:underline'
      }
      onClick={(event) => event.stopPropagation()}
    >
      {entry.name}
    </Link>
  )
}

export function readHref(org: string, ws: string, account: string, trail: string, shared: boolean) {
  const query = new URLSearchParams({ org, ws })
  if (!trail) return shared ? '/shared?' + query + '&tab=shared' : '/drive?' + query
  query.set('account', account)
  query.set('googlePath', trail)
  if (shared) query.set('fromShared', '1')
  return '/drive?' + query
}
