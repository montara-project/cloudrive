import type { CapacityAccount } from '@/lib/api/dtos/manager-capacity'
import type { VirtualPoolForm } from '@/lib/api/dtos/virtual-pools'
import type { VirtualPool } from '@/lib/api/models/virtual-pools'

import { memberInput, newMember } from '@/lib/api/dtos/virtual-pools'

type Quota = { free: number; reserve: number; pending: number; limit: number }
const room = (q: Quota) => Math.max(0, Math.min(q.limit, q.free - q.reserve - q.pending))

// Match placement: linked accounts share free space and the highest reserve.
// Per-member limits apply only to bytes stored by this pool.
export function poolSpace(
  members: VirtualPoolForm['members'],
  readings: CapacityAccount[],
  pool?: VirtualPool
) {
  const byId = new Map(readings.map((a) => [a.account_id, a]))
  const stored = new Map(pool?.members.map((m) => [m.account_id, m.used_bytes]))
  const groups = new Map<string, Quota>()
  let unknown = 0
  function entry(m: ReturnType<typeof memberInput>) {
    const a = byId.get(m.account_id)
    if (!a || a.failure || a.free_bytes == null || a.available_bytes == null) return
    const key = a.quota_group || a.account_id
    const previous = groups.get(key)
    const quota = {
      free: Math.min(previous?.free ?? Infinity, a.free_bytes),
      pending: Math.max(previous?.pending ?? 0, a.pending_bytes),
      reserve: Math.max(previous?.reserve ?? 0, a.reserve_bytes, m.reserve_bytes),
      limit:
        (previous?.limit ?? 0) +
        Math.max(0, (m.limit_bytes ?? Infinity) - (stored.get(m.account_id) ?? 0)),
    }
    if (Number.isNaN(room(quota))) return
    return { key, quota, delta: room(quota) - (previous ? room(previous) : 0) }
  }
  let total = 0
  for (const m of members.map(memberInput)) {
    const item = entry(m)
    if (!item) {
      unknown++
      continue
    }
    groups.set(item.key, item.quota)
    total += item.delta
  }
  return {
    total: groups.size ? total : null,
    unknown,
    free(id: string) {
      const a = byId.get(id)
      return a?.failure ? null : a?.free_bytes
    },
    withAccount(id: string) {
      const item = entry(memberInput(newMember(id), members.length))
      return item ? total + item.delta : null
    },
  }
}
