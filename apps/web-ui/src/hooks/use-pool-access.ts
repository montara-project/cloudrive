import { useQuery } from '@tanstack/react-query'

import { isDenied } from '@/components/block/pools/pool-parts'
import { queries } from '@/lib/api/queries'

import { useSession } from './use-session'
import { useWorkspaceContext } from './use-workspace-context'

/** Virtual drives are for organization owners and admins. The server enforces the same rule. */
export function usePoolAccess() {
  const { orgId, wsId } = useWorkspaceContext()
  const { data: session } = useSession()
  const userId = session?.user.id ?? ''
  const members = useQuery({
    ...queries.organizations.members.list(orgId, { limit: 100 }),
    enabled: !!orgId && !!userId,
  })
  const role = members.data?.data.find((m) => m.user_id === userId)?.role
  // A failed refetch keeps the old list, so a removed member would still look like an admin.
  const allowed = !!wsId && !isDenied(members.error) && (role === 'owner' || role === 'admin')
  return { userId, orgId, wsId, allowed }
}
