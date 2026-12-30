import { formatBytes } from '@cloudrive/shared/lib'

import type { TransferJob } from '@/lib/api/dtos/transfer-center'
import type { Models } from '@/lib/api/models'
import type { SyncAccount } from '@/lib/api/services/types/s3'

import { nearCapacity, plural, signInStatuses } from '@/components/block/dashboard/dashboard-model'

type Account = Models.StorageAccount & { label: string; providerName?: string }
type Notice = {
  id: string
  kind: 'login' | 'capacity' | 'error' | 'sync' | 'transfer'
  title: string
  detail: string
  at: string
  to: '/storage' | '/settings/sync' | '/storage-manager'
  search: Record<string, string>
}

export function workspaceNotices(
  accounts: Account[],
  sync: SyncAccount[],
  jobs: TransferJob[],
  storageAlerts: boolean
) {
  const items: Notice[] = []
  const statuses = new Map(sync.map((item) => [item.account_id, item]))
  for (const account of accounts) {
    const { id, status, label, usage, updated_at: at } = account
    const storage = { to: '/storage', search: { status }, at } as const
    if (signInStatuses.includes(status)) {
      items.push({
        ...storage,
        id: `login:${id}:${at}`,
        kind: 'login',
        title: `${label} needs sign-in`,
        detail: `Reconnect ${account.providerName || 'this account'} to resume syncing.`,
      })
    } else if (status === 'error') {
      items.push({
        ...storage,
        id: `error:${id}:${at}`,
        kind: 'error',
        title: `${label} needs attention`,
        detail: 'Check the storage connection.',
      })
    } else if (status === 'active') {
      if (storageAlerts && usage?.total_bytes && nearCapacity(account)) {
        items.push({
          ...storage,
          at: usage.checked_at,
          id: `capacity:${id}:${usage.total_bytes}:${usage.used_bytes >= usage.total_bytes}`,
          kind: 'capacity',
          title: `${label} is ${usage.used_bytes >= usage.total_bytes ? 'full' : 'almost full'}`,
          detail: `${formatBytes(usage.used_bytes)} of ${formatBytes(usage.total_bytes)} used${account.providerName ? ' in ' + account.providerName : ''}.`,
        })
      }
      const state = statuses.get(id)
      if (state && (state.status === 'failed' || state.status === 'warning')) {
        items.push({
          id: `sync:${id}:${state.status}:${state.updated_at ?? at}`,
          kind: 'sync',
          title: `${label} sync ${state.status}`,
          detail: 'View sync activity for details.',
          at: state.updated_at ?? at,
          to: '/settings/sync',
          search: { account: id },
        })
      }
    }
  }
  for (const job of jobs) {
    if (!job.finished_at || job.status === 'canceled') continue
    const success = job.status === 'completed'
    items.push({
      id: `transfer:${job.id}`,
      kind: success ? 'transfer' : 'error',
      title: success ? 'Transfer complete' : 'Transfer needs attention',
      detail: success
        ? `${plural(job.files_done, 'file')} ${job.operation === 'move' ? 'moved' : 'copied'} to ${job.destination.name} · ${formatBytes(job.bytes_done)}`
        : job.message || 'Review the transfer in Storage Manager.',
      at: job.finished_at,
      to: '/storage-manager',
      search: { tab: 'transfers' },
    })
  }
  return items.sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
}

export function readNoticeIds(key: string): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : []
  } catch {
    return []
  }
}
