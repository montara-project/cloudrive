import { differenceInCalendarDays, differenceInMinutes, formatDistanceToNowStrict } from 'date-fns'

import type { Models } from '@/lib/api/models'
import type { View } from '@/lib/api/models/account-directory'
import type { Pool } from '@/lib/api/models/pools'

import { accountLabels } from '@/components/layout/account-labels'
import { providerTitle } from '@/components/layout/account-name'

export const tabs = {
  all: 'All accounts',
  signin: 'Needs sign-in',
  near: 'Near capacity',
  healthy: 'Healthy',
}
export const sorts = {
  status: 'Status first',
  display_name: 'Account',
  provider: 'Provider',
  used_bytes: 'Storage used',
  sync: 'Last sync',
  free_bytes: 'Free space',
  checked_at: 'Last checked',
  created_at: 'Date added',
}
export const groups = { provider: 'Provider', status: 'Status', pool: 'Pool' }
export const pageSize = 12
export function health(a: Models.StorageAccount): 'signin' | 'near' | 'healthy' {
  if (a.status !== 'active') return 'signin'
  const u = a.usage
  return u?.total_bytes && u.used_bytes >= u.total_bytes * 0.9 ? 'near' : 'healthy'
}
export function since(value?: string | null) {
  if (!value) return 'Never'
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return 'Unknown'
  const now = new Date()
  if (differenceInCalendarDays(now, date) === 1) return 'Yesterday'
  const minutes = differenceInMinutes(now, date)
  return minutes < 1
    ? 'Just now'
    : minutes < 60
      ? minutes + ' min ago'
      : formatDistanceToNowStrict(date, { addSuffix: true })
}

export function directory(
  accounts: Models.StorageAccount[],
  providers: Models.Provider[],
  pools: Pool[]
) {
  const names = accountLabels(accounts, providers)
  const byId = new Map(providers.map((p) => [p.id, p]))
  const memberships = new Map<string, Pool[]>()
  for (const pool of pools)
    for (const member of pool.members) {
      const list = memberships.get(member.account_id) ?? []
      list.push(pool)
      memberships.set(member.account_id, list)
    }
  return accounts.map((a) => {
    const provider = byId.get(a.provider_id)
    return {
      a,
      provider,
      name: names.get(a.id)!,
      providerName: providerTitle(provider?.slug) || provider?.name || 'Unknown',
      identity: a.account_email || a.source?.endpoint || a.external_account_id,
      pools: memberships.get(a.id) ?? [],
      status: health(a),
    }
  })
}
export type Entry = ReturnType<typeof directory>[number]
const priority = { signin: 0, near: 1, healthy: 2 }
function sortValue(row: Entry, sort: string) {
  const { a } = row
  switch (sort) {
    case 'display_name':
      return row.name
    case 'provider':
      return row.providerName
    case 'used_bytes':
      return a.usage?.used_bytes
    case 'free_bytes':
      return a.usage?.total_bytes ? a.usage.total_bytes - a.usage.used_bytes : undefined
    case 'sync':
      return a.last_synced_at
    case 'created_at':
      return a.created_at
    case 'checked_at':
      return a.usage?.checked_at
    default:
      return priority[row.status]
  }
}
export function groupName(r: Entry, key: string) {
  if (key === 'provider') return r.providerName
  if (key === 'status') return tabs[r.status]
  if (key === 'pool') return r.pools.map((p) => p.name).join(', ') || 'No pool'
  return ''
}
export function matches(
  entries: Entry[],
  v: View,
  pinned: string[],
  labels: Record<string, string[]>
) {
  const q = v.q.trim().toLowerCase()
  const pins = new Set(pinned)
  const counts = { all: 0, signin: 0, near: 0, healthy: 0 }
  const rows = entries.filter((r) => {
    const { a } = r
    if (v.provider && v.provider !== a.provider_id) return false
    if (v.pool && (v.pool === 'none' ? r.pools.length : !r.pools.some((p) => p.id === v.pool)))
      return false
    if (
      (v.filter === 'pinned' && !pins.has(a.id)) ||
      (v.filter === 'unknown' && a.usage?.total_bytes)
    )
      return false
    if (v.label && !labels[a.id]?.includes(v.label)) return false
    if (
      q &&
      ![
        r.name,
        r.identity,
        a.display_name,
        a.source?.endpoint,
        a.source?.bucket,
        ...(labels[a.id] ?? []),
      ].some((x) => x?.toLowerCase().includes(q))
    )
      return false
    counts.all++
    counts[r.status]++
    // A link can ask for several statuses at once, separated by commas.
    return (
      !v.status ||
      v.status === 'all' ||
      v.status === r.status ||
      v.status.split(',').includes(a.status)
    )
  })
  rows.sort((a, b) => {
    const group = groupName(a, v.group).localeCompare(groupName(b, v.group))
    if (group) return group
    const x = sortValue(a, v.sort),
      y = sortValue(b, v.sort)
    if (x == null || y == null) return Number(x == null) - Number(y == null)
    const cmp =
      typeof x === 'number' && typeof y === 'number'
        ? x - y
        : x.toString().localeCompare(y.toString(), undefined, { numeric: true })
    return v.dir === 'desc' ? -cmp : cmp
  })
  return { rows, counts }
}
