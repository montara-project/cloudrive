import type { FolderContents } from '@/lib/api/dtos/manager-cleanup'
import type {
  Pool,
  PoolAutoResult,
  PoolCandidate,
  PoolFile,
  PoolLocation,
  PoolMemberStatus,
  PoolSuggestion,
  PoolSuggestions,
} from '@/lib/api/models/pools'

import { format as drivePreviewFormat } from '../drive/preview-format'

export const memberStatus: Record<PoolMemberStatus, string> = {
  ok: 'Ready',
  read_only: 'View only',
  denied: 'No access',
  missing: 'Folder not shared',
  quota: 'Google is busy',
  unavailable: 'Google unavailable',
  timeout: 'Check timed out',
  identity_changed: 'Different Google account',
  owner_changed: 'Folder owner changed',
  disconnected: 'Reconnect account',
  unchecked: 'Not checked yet',
}

export const poolHealth: Record<Pool['health'], string> = {
  healthy: 'Healthy',
  degraded: 'Needs attention',
  unavailable: 'Unavailable',
  unchecked: 'Not checked yet',
}

const actions: Record<string, string> = {
  created: 'Pool created',
  updated: 'Pool updated',
  deleted: 'Pool deleted',
  member_added: 'Account added',
  member_removed: 'Account removed',
  health_changed: 'Account status changed',
  upload_started: 'Upload started',
  upload_failover: 'Upload moved to another account',
  upload_completed: 'Upload completed',
  upload_failed: 'Upload failed',
  upload_canceled: 'Upload canceled',
}

const reasons: Record<string, string> = {
  no_capacity: 'No connected account has enough free space.',
  no_eligible_account: 'No account in this pool can upload right now.',
  access_denied: 'The account can no longer add files to this folder.',
  verification_failed:
    'Google saved something that did not match. Check the folder in Google Drive.',
  unconfirmed: 'Google did not confirm the file. Check the folder in Google Drive.',
  expired: 'The upload was idle for too long.',
  provider_error: 'Google could not finish the upload.',
  provider_busy: 'Google is busy. Try again in a few minutes.',
  name_exists: 'A file with this name already exists in the folder.',
  idempotency_mismatch: 'The file changed since this upload started. Select it again.',
  denied: 'Google denied access.',
  session_expired: 'The upload session expired.',
}

const words = (value: string) => {
  const text = value.replaceAll('_', ' ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export const actionLabel = (action: string) => actions[action] ?? words(action)
export const reasonLabel = (reason: string) =>
  reasons[reason] ??
  (Object.hasOwn(memberStatus, reason) ? memberStatus[reason as PoolMemberStatus] : words(reason))

export const accountLabel = (account: { display_name: string; email: string | null }) =>
  account.email && account.email !== account.display_name
    ? `${account.display_name} · ${account.email}`
    : account.display_name

export const canJoin = (a: PoolCandidate) => a.eligible_member && !a.duplicate_of

export const percent = (used: number | null, total: number | null) =>
  used !== null && total ? Math.min(100, Math.round((used / total) * 100)) : null

export const formatOwnerLabel = (owner: PoolSuggestion['owner']) =>
  owner?.email || owner?.name || 'Unknown owner'

export function filterPoolSuggestions(
  suggestions: PoolSuggestion[],
  existingFolderIds: ReadonlySet<string>
) {
  const seen = new Set<string>()
  const out: PoolSuggestion[] = []
  for (const s of suggestions) {
    if (!s.folder_id || existingFolderIds.has(s.folder_id) || seen.has(s.folder_id)) continue
    seen.add(s.folder_id)
    out.push(s)
  }
  return out
}

export function paginateItems<T>(items: T[], page: number, pageSize: number) {
  const safeSize = Math.max(1, pageSize)
  const totalPages = Math.max(1, Math.ceil(items.length / safeSize))
  const current = Math.min(Math.max(1, page), totalPages)
  const start = (current - 1) * safeSize
  return {
    page: current,
    totalPages,
    items: items.slice(start, start + safeSize),
  }
}

export function summarizeSuggestionIssues(metadata: PoolSuggestions['metadata']) {
  const failed = metadata.accounts.filter((a) => a.status !== 'ok' && a.status !== 'partial')
  const unlistedFailed = Math.max(0, metadata.failed_accounts - failed.length)
  const notes: string[] = []
  if (metadata.failed_accounts > 0) {
    const details = failed.slice(0, 5).map((a) => {
      const reason = memberStatus[a.status as PoolMemberStatus] ?? words(a.status)
      return `${accountLabel(a)} (${reason})`
    })
    const more = unlistedFailed + Math.max(0, failed.length - 5)
    const suffix = more > 0 ? `, and ${more} more` : ''
    notes.push(
      `Could not scan ${metadata.failed_accounts} ${metadata.failed_accounts === 1 ? 'account' : 'accounts'}${details.length ? `: ${details.join(', ')}${suffix}` : ''}.`
    )
  }
  if (metadata.truncated) {
    notes.push(
      `Showing the first ${Math.min(metadata.total, 100)} of ${metadata.total} matching folders. Use New pool to enter another folder directly.`
    )
  } else if (metadata.partial_accounts > 0 || (metadata.partial && !metadata.failed_accounts)) {
    notes.push(
      'Results may be incomplete because some accounts have more folders or reached the scan limit.'
    )
  }
  return notes
}

export function validPoolItemName(name: string) {
  const trimmed = name.trim()
  return (
    trimmed.length > 0 &&
    trimmed.length <= 255 &&
    trimmed !== '.' &&
    trimmed !== '..' &&
    !trimmed.includes('/') &&
    !trimmed.includes('\\') &&
    !/\p{Cc}/u.test(trimmed)
  )
}

export function poolDriveUrl(fileId: string) {
  return 'https://drive.google.com/open?' + new URLSearchParams({ id: fileId })
}

export function poolViewHref(
  poolId: string,
  options: { orgId?: string; wsId?: string; view?: 'files' | 'overview' | 'history' } = {}
) {
  const params = new URLSearchParams()
  if (options.orgId) params.set('org', options.orgId)
  if (options.wsId) params.set('ws', options.wsId)
  params.set('pool', poolId)
  if (!options.view || options.view === 'files') return `/virtual-drives?${params.toString()}`
  params.set('view', options.view)
  return `/pools?${params.toString()}`
}

export function sortPoolsByName<T extends Pick<Pool, 'name' | 'id'>>(pools: T[]) {
  return [...pools].sort(
    (a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id)
  )
}

/** Two pools can share a name, so the folder owner tells them apart. */
export const poolOptionLabel = (pool: Pick<Pool, 'name' | 'folder_owner'>) =>
  pool.folder_owner
    ? `${pool.name} · ${pool.folder_owner.email || pool.folder_owner.name}`
    : pool.name

// A folder name is not unique, even for the same owner.
export function poolLabels(pools: Pool[], showOwner = false) {
  const counts = new Map<string, number>()
  for (const { name } of pools) counts.set(name, (counts.get(name) ?? 0) + 1)
  return new Map(
    pools.map((pool) => {
      const duplicate = (counts.get(pool.name) ?? 0) > 1
      const label = duplicate || showOwner ? poolOptionLabel(pool) : pool.name
      return [pool.id, duplicate ? `${label} · …${pool.folder_id.slice(-8)}` : label] as const
    })
  )
}

export const poolUploadTarget = (
  wsId: string,
  pool: Pick<Pool, 'id' | 'name' | 'folder_id'>,
  folderId: string,
  crumbs: { name: string }[]
) => ({
  wsId,
  poolId: pool.id,
  folder: folderId === pool.folder_id ? undefined : folderId,
  place: [pool.name, ...crumbs.slice(1).map((crumb) => crumb.name)].join(' / '),
})

export function formatPoolAutoNotice(result: PoolAutoResult | undefined): string | null {
  if (!result) return null
  if (result.created > 0) {
    const noun = result.created === 1 ? 'virtual drive' : 'virtual drives'
    return result.partial
      ? `Added ${result.created} ${noun}. Some accounts or folders could not be checked.`
      : `Added ${result.created} ${noun}.`
  }
  if (result.partial) return 'Auto-sync was partial. Some accounts or folders could not be checked.'
  return null
}

export function poolPreviewFormat(file: Pick<PoolFile, 'name' | 'mime_type'>) {
  return drivePreviewFormat({
    id: '',
    name: file.name,
    type: 'file',
    size: 0,
    content_type: file.mime_type,
    last_modified: '',
    account_id: '',
    account_name: '',
    provider_slug: 'google_drive',
  })
}

export function distributionSharePercent(
  bytes: number,
  totalBytes: number,
  files: number,
  totalFiles: number
) {
  if (totalBytes > 0) return Math.min(100, Math.round((bytes / totalBytes) * 100))
  if (totalFiles > 0) return Math.min(100, Math.round((files / totalFiles) * 100))
  return 0
}

export function filterPools(
  pools: Pool[],
  tab: string,
  search: string,
  account: string,
  sort: string
) {
  const term = search.trim().toLowerCase()
  const matches = pools.filter((pool) => {
    if (tab === 'healthy' && pool.health !== 'healthy') return false
    if (tab === 'attention' && pool.health === 'healthy') return false
    if (account && !pool.members.some((m) => m.account_id === account)) return false
    return (
      !term ||
      [pool.name, pool.folder_name, ...pool.members.map(accountLabel)].some((value) =>
        value.toLowerCase().includes(term)
      )
    )
  })
  const rows = sortPoolsByName(matches)
  if (sort === 'attention')
    rows.sort((a, b) => Number(a.health === 'healthy') - Number(b.health === 'healthy'))
  if (sort === 'free')
    rows.sort((a, b) => (b.capacity.free_bytes ?? -1) - (a.capacity.free_bytes ?? -1))
  return rows
}

export function selectedCapacity(accounts: PoolCandidate[], owner: string, members: string[]) {
  const selected = new Set([owner, ...members])
  const included = accounts.filter((a) => selected.has(a.account_id))
  const free = included.flatMap((a) => (a.free_bytes === null ? [] : [a.free_bytes]))
  return {
    count: included.length,
    total:
      free.length === included.length && free.length ? free.reduce((sum, n) => sum + n, 0) : null,
    largest: free.length ? Math.max(...free) : null,
  }
}

// Only a verified shortcut to this folder from a current, readable member counts.
export function driveLocations(pools: Pool[], rows: PoolLocation[]) {
  const byFolder = new Map(
    pools.map((p) => [
      p.folder_id,
      new Set(
        p.members
          .filter((m) => m.status === 'ok' || m.status === 'read_only')
          .map((m) => m.account_id)
      ),
    ])
  )
  const groups = new Map<string, PoolLocation[]>()
  for (const row of rows) {
    if (!byFolder.get(row.folder_id)?.has(row.account_id)) continue
    const group = groups.get(row.folder_id) ?? []
    group.push(row)
    groups.set(row.folder_id, group)
  }
  for (const group of groups.values()) group.sort((a, b) => Number(a.shortcut) - Number(b.shortcut))
  return groups
}

export const contentFilters = ['All', 'With files', 'Empty'] as const
export function matchesContents(
  value: FolderContents | null | undefined,
  filter: (typeof contentFilters)[number]
) {
  if (filter === 'All') return true
  if (!value) return false
  return filter === 'Empty' ? value.files === 0 && value.folders === 0 : value.files > 0
}
