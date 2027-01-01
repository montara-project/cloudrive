import { formatBytes } from '@cloudrive/shared/lib'

import type { CapacityAlert } from '@/lib/api/dtos/manager-capacity'
import type { TransferJob } from '@/lib/api/dtos/transfer-center'
import type { Models } from '@/lib/api/models'
import type { SyncAccount } from '@/lib/api/services/types/s3'

import { nearCapacity, plural, signInStatuses } from '@/components/block/dashboard/dashboard-model'
import { failures } from '@/components/block/manager/overview-model'
import { reasonLabel } from '@/components/block/pools/pool-model'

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

const capacityDetail = {
  full: 'Free up space or move files to another account.',
  reserve: 'Smart uploads skip this account until you free up space.',
  critical: 'Free up space or move files to another account.',
  warning: 'Free up space before uploads are blocked.',
  reserve_soon: 'At the current growth, uploads are blocked within 7 days.',
}

function alertNotice(alert: CapacityAlert, account?: Account): Notice {
  const { id, at, count } = alert
  const label = account?.label ?? 'Smart uploads'
  const manager = { id, at, to: '/storage-manager' } as const
  switch (alert.kind) {
    case 'capacity': {
      const title = {
        full: 'is full',
        reserve: 'reached its reserve',
        reserve_soon: 'is close to its reserve',
        critical: 'is almost full',
        warning: 'is filling up',
      }[alert.state]
      return {
        ...manager,
        kind: 'capacity',
        title: `${label} ${title}`,
        detail: `${Math.floor(alert.used_percent ?? 0)}% used. ${capacityDetail[alert.state]}`,
        search: { tab: 'overview' },
      }
    }
    case 'upload':
      return {
        ...manager,
        kind: 'error',
        title: account ? `${label}: ${count} uploads failed` : `${count} smart uploads failed`,
        detail: reasonLabel(alert.reason),
        search: { tab: 'overview' },
      }
    case 'sync':
      return {
        id,
        at,
        kind: 'sync',
        title: `${label} sync had ${count} problems`,
        detail:
          failures[alert.reason as keyof typeof failures] || 'Some files could not be verified.',
        to: '/settings/sync',
        search: { account: alert.account_id ?? '' },
      }
    case 'account':
      return {
        id,
        at,
        ...connection(alert.state, label, account?.providerName),
        to: '/storage',
        search: { status: alert.state },
      }
  }
}

function connection(status: string, label: string, provider?: string) {
  return signInStatuses.includes(status)
    ? ({
        kind: 'login',
        title: `${label} needs sign-in`,
        detail: `Reconnect ${provider || 'this account'} to resume syncing.`,
      } as const)
    : ({
        kind: 'error',
        title: `${label} needs attention`,
        detail: 'Check the storage connection.',
      } as const)
}

/** With server `alerts`, only single sync problems and transfers are worked out here. */
export function workspaceNotices(
  accounts: Account[],
  sync: SyncAccount[],
  jobs: TransferJob[],
  storageAlerts: boolean,
  alerts?: CapacityAlert[]
) {
  const items: Notice[] = []
  const repeated = new Set<string | null>()
  const byId = new Map(accounts.map((account) => [account.id, account]))
  for (const alert of alerts ?? []) {
    const account = byId.get(alert.account_id ?? '')
    if (alert.account_id && !account) continue
    if (alert.kind === 'sync') repeated.add(alert.account_id)
    if (alert.kind !== 'capacity' || storageAlerts) items.push(alertNotice(alert, account))
  }
  const statuses = new Map(sync.map((item) => [item.account_id, item]))
  for (const account of accounts) {
    const { id, status, label, usage, updated_at: at } = account
    const storage = { to: '/storage', search: { status }, at } as const
    if (signInStatuses.includes(status) || status === 'error') {
      if (alerts) continue
      const notice = connection(status, label, account.providerName)
      items.push({ ...storage, ...notice, id: `${notice.kind}:${id}:${at}` })
    } else if (status === 'active') {
      if (!alerts && storageAlerts && usage?.total_bytes && nearCapacity(account)) {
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
      if (state && !repeated.has(id) && (state.status === 'failed' || state.status === 'warning')) {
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

/** Forgets a quota problem once it is over, so that it is reported if it returns. */
export function liveNoticeIds(ids: string[], alerts: CapacityAlert[]) {
  const live = new Set(alerts.map((alert) => alert.id))
  return ids.filter((id) => !id.startsWith('alert:capacity:') || live.has(id))
}

export function readNoticeIds(key: string): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : []
  } catch {
    return []
  }
}
