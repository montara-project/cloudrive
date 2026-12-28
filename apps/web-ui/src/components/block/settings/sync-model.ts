import type { SyncAccount } from '@/hooks/use-sync-monitor'
import type { SyncAction } from '@/lib/api/services/sync'

export const statuses = {
  indexed: 'Indexed',
  indexing: 'Indexing',
  queued: 'Queued',
  paused: 'Paused',
  warning: 'Warning',
  failed: 'Failed',
} satisfies Record<SyncAccount['status'], string>

export function availableActions(status: SyncAccount['status'], canManage: boolean): SyncAction[] {
  if (!canManage) return []
  if (status === 'paused') return ['resume']
  if (status === 'failed' || status === 'warning') return ['retry', 'sync', 'pause', 'reindex']
  return ['sync', 'pause', 'reindex']
}

export function filterAccounts(accounts: SyncAccount[], query: string, status: string) {
  const search = query.trim().toLowerCase()
  return accounts.filter(
    (a) =>
      (!status || status === a.status) &&
      [a.account_name, a.provider_slug.replaceAll('_', ' '), a.account_id].some((value) =>
        value.toLowerCase().includes(search)
      )
  )
}

export function accountPage(accounts: SyncAccount[], page: number) {
  const pages = Math.max(1, Math.ceil(accounts.length / 10))
  const current = Math.min(page, pages)
  return { pages, current, rows: accounts.slice((current - 1) * 10, current * 10) }
}
