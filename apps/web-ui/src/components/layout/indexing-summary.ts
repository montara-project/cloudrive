import type { SyncMonitor } from '@/hooks/use-sync-monitor'

export function indexingSummary(data?: SyncMonitor) {
  let active = 0
  let paused = 0
  let failed = 0
  let warnings = 0
  let latest = 0
  for (const account of data?.accounts ?? []) {
    if (account.status === 'queued' || account.status === 'indexing') active++
    if (account.status === 'paused') paused++
    if (account.status === 'failed') failed++
    if (account.status === 'warning') warnings++
    latest = Math.max(latest, Date.parse(account.updated_at ?? '') || 0)
  }
  const percent = data?.total_accounts
    ? Math.round((100 * data.indexed_accounts) / data.total_accounts)
    : null
  return { active, paused, failed, warnings, latest, percent }
}
