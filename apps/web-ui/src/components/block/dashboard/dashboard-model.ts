import type { Models } from '@/lib/api/models'
import type { StorageSummary } from '@/lib/api/services/types/storage-account'

/** An account counts as near capacity from this share of its known quota. */
export const NEAR_CAPACITY_RATIO = 0.9

// Statuses that ask the person to sign in again; an error is separate because
// reconnecting does not always fix it.
export const signInStatuses: readonly string[] = ['expired', 'revoked', 'pending_auth']

export type AccountHealth = {
  total: number
  healthy: number
  needSignIn: number
  nearCapacity: number
  failed: number
  /** The first sign-in status with a count, for the filtered storage link. */
  signInStatus?: string
}

export type ProviderUsage = {
  id: string
  name: string
  slug: string
  protocol: string
  accounts: number
  used: number
  total: number
  /** False when no account in the group reported a usable usage value. */
  measured: boolean
}

export function plural(count: number, one: string, many = one + 's') {
  return `${count} ${count === 1 ? one : many}`
}

/**
 * Near capacity needs a known limit and an active row: an expired account is
 * already counted as needing sign-in, and an unknown quota is not full.
 */
export function nearCapacity(account: Models.StorageAccount) {
  const total = account.usage?.total_bytes
  const used = account.usage?.used_bytes
  return (
    account.status === 'active' &&
    typeof total === 'number' &&
    total > 0 &&
    typeof used === 'number' &&
    used / total >= NEAR_CAPACITY_RATIO
  )
}

export function accountHealth(
  summary: StorageSummary | undefined,
  accounts: readonly Models.StorageAccount[]
): AccountHealth {
  const byStatus =
    summary?.by_status ??
    accounts.reduce<Record<string, number>>((counts, account) => {
      counts[account.status] = (counts[account.status] ?? 0) + 1
      return counts
    }, {})
  const near = accounts.filter(nearCapacity).length
  const active = byStatus.active ?? 0
  const signInStatus = signInStatuses.find((status) => (byStatus[status] ?? 0) > 0)
  return {
    total: summary?.accounts_total ?? accounts.length,
    healthy: Math.max(0, active - near),
    needSignIn: signInStatuses.reduce((count, status) => count + (byStatus[status] ?? 0), 0),
    nearCapacity: near,
    failed: byStatus.error ?? 0,
    ...(signInStatus && { signInStatus }),
  }
}

/**
 * Storage per provider, biggest first. Accounts whose provider is missing
 * from the catalog still appear so their bytes are never silently dropped.
 */
export function providerUsage(
  accounts: readonly Models.StorageAccount[],
  providers: readonly Models.Provider[]
): ProviderUsage[] {
  const catalog = new Map(providers.map((provider) => [provider.id, provider]))
  const groups = new Map<string, ProviderUsage>()
  for (const account of accounts) {
    const provider = catalog.get(account.provider_id)
    const id = provider?.id ?? account.provider_id
    const group = groups.get(id) ?? {
      id,
      name: provider?.name || 'Other storage',
      slug: provider?.slug ?? '',
      protocol: provider?.protocol ?? '',
      accounts: 0,
      used: 0,
      total: 0,
      measured: false,
    }
    group.accounts += 1
    if (account.usage) {
      group.used += account.usage.used_bytes ?? 0
      group.total += account.usage.total_bytes ?? 0
      group.measured ||= account.usage.used_bytes != null || account.usage.total_bytes != null
    }
    groups.set(id, group)
  }
  return [...groups.values()].sort(
    (a, b) => b.used - a.used || b.accounts - a.accounts || a.name.localeCompare(b.name)
  )
}

/**
 * Storage used across every account, including accounts that report usage but
 * no limit: "used across N accounts" must not shrink when a provider hides
 * its quota. The server's two aggregates add to exactly that.
 */
export function storageUsed(
  summary: StorageSummary | undefined,
  accounts: readonly Models.StorageAccount[]
) {
  if (summary) return summary.quota.used_bytes + summary.used_only.used_bytes
  return accounts.reduce((sum, account) => sum + (account.usage?.used_bytes ?? 0), 0)
}
