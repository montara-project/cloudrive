import type { Models } from '@/lib/api/models'
import type { StorageSummary } from '@/lib/api/services/types/storage-account'

export const freshness = 15 * 60 * 1000

export const failureCooldown = 60_000
export function supportsUsage(provider?: Models.Provider) {
  return (
    !!provider?.is_active && ['oauth2_cloud', 's3_compatible', 'local'].includes(provider.protocol)
  )
}
export function staleIds(
  rows: Models.StorageAccount[],
  providers: Models.Provider[],
  failedAt: (id: string) => number,
  now = Date.now()
) {
  const supported = new Set(providers.filter(supportsUsage).map((p) => p.id))
  const checked = (row: Models.StorageAccount) => (row.usage ? Date.parse(row.usage.checked_at) : 0)
  return rows
    .filter(
      (row) =>
        row.status === 'active' &&
        supported.has(row.provider_id) &&
        now - failedAt(row.id) >= failureCooldown &&
        (!row.usage || now - checked(row) > freshness)
    )
    .sort((a, b) => checked(a) - checked(b))
    .slice(0, 10)
    .map((row) => row.id)
}

export function summaryText(
  { quota, used_only, unknown_accounts }: StorageSummary,
  bytes: (n: number) => string
) {
  return {
    known: quota.total_bytes
      ? bytes(quota.used_bytes) +
        ' / ' +
        bytes(quota.total_bytes) +
        ' · ' +
        bytes(Math.max(0, quota.total_bytes - quota.used_bytes)) +
        ' free'
      : '—',
    usedOnly: used_only.accounts
      ? (used_only.partial_accounts ? '≥ ' : '') + bytes(used_only.used_bytes)
      : '—',
    unchecked: String(unknown_accounts),
  }
}
