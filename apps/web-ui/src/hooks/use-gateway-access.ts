import { useQuery } from '@tanstack/react-query'

import { queries } from '@/lib/api/queries'

import { useSession } from './use-session'

export function useGatewayAccess(orgId: string) {
  const session = useSession()
  const members = useQuery(queries.organizations.members.all(orgId))
  const role =
    !members.isError && members.data?.data.find((m) => m.user_id === session.data?.user.id)?.role
  return role === 'owner' || role === 'admin'
}
