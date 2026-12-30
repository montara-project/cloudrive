import { useQuery } from '@tanstack/react-query'

import { poolKinds, poolRef, poolSlugs, type PoolKind } from '@/lib/api/pool-ref'
import { poolQueries } from '@/lib/api/queries/pools'
import { virtualPoolQueries } from '@/lib/api/queries/virtual-pools'

import { poolLabels, sortPoolsByName } from '../pools/pool-model'

export type PoolDestination = {
  /** See pool-ref.ts. */
  id: string
  kind: PoolKind
  name: string
  slug: string
  provider: string
}

/** Both kinds of pool in the shape of an account option. One failing list never hides the other. */
export function usePoolDestinations(wsId: string, enabled = true) {
  const on = enabled && !!wsId
  const virtual = useQuery({ ...virtualPoolQueries.list(wsId), enabled: on })
  const shared = useQuery({ ...poolQueries.list(wsId), enabled: on, refetchOnWindowFocus: false })
  // Data from before a failed refresh may belong to access that is gone.
  const sharedPools = shared.isError ? [] : sortPoolsByName(shared.data ?? [])
  const labels = poolLabels(sharedPools, true)
  const option = (kind: PoolKind, id: string, name: string): PoolDestination => ({
    id: poolRef(kind, id),
    kind,
    name,
    slug: poolSlugs[kind],
    provider: poolKinds[kind],
  })
  return {
    pools: [
      ...(virtual.isError ? [] : sortPoolsByName(virtual.data ?? [])).map((p) =>
        option('virtual', p.id, p.name)
      ),
      ...sharedPools.map((p) => option('shared', p.id, labels.get(p.id)!)),
    ],
    loading: on && (virtual.isPending || shared.isPending),
    error: virtual.error ?? shared.error,
    retry: () => {
      if (virtual.isError) void virtual.refetch()
      if (shared.isError) void shared.refetch()
    },
  }
}
