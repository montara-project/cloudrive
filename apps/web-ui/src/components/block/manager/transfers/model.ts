import { formatBytes } from '@cloudrive/shared/lib'

import type {
  CompareEntry,
  CompareStatus,
  TransferItem,
  TransferJob,
  TransferNode,
  TransferOperation,
  TransferRef,
  TransferState,
} from '@/lib/api/dtos/transfer-center'

import { parsePoolRef } from '@/lib/api/pool-ref'

export const MAX_ITEMS = 200

export type Side = 'left' | 'right'
export type Crumb = { id: string; key: string; name: string; shared?: boolean }
export type Location = { account: string; trail: Crumb[] }
export type Picked = Pick<TransferNode, 'id' | 'key' | 'name' | 'folder' | 'size'> &
  Partial<Pick<TransferNode, 'move_blocked'>>
export type Draft = {
  operation: TransferOperation
  source: string
  items: Picked[]
  destination: Location
}

// An S3 bucket can hold a file "a" and a folder "a/" at the same path.
export const nodeKey = (n: Pick<Picked, 'id' | 'key' | 'folder'>) =>
  `${n.folder ? 'd' : 'f'}:${n.id || n.key}`

export function folderRef({ account, trail }: Location): TransferRef {
  const last = trail.at(-1)
  return { account_id: account, id: last?.id ?? '', key: last?.key ?? '' }
}

export const pathLabel = (trail: Crumb[]) => '/' + trail.map((c) => c.name).join('/')

/** Why a transfer cannot start, or '' when it can. The server checks everything again. */
export function blocked({ operation, source, items, destination }: Draft) {
  if (!items.length) return 'Select files or folders first.'
  if (parsePoolRef(source)) return 'Files can be sent to a pool, but not from one.'
  if (items.length > MAX_ITEMS) return `Select at most ${MAX_ITEMS} items at a time.`
  if (!destination.account) return 'Choose a destination.'
  if (destination.account === source) return 'Choose a different account as the destination.'
  if (operation === 'move') {
    // The scan can still allow a shared item when the destination keeps everyone's access.
    const item = items.find((i) => i.move_blocked && i.move_blocked !== 'shared')
    if (item) return `“${item.name}” can only be copied. ${reasonLabel(item.move_blocked ?? '')}`
  }
  return ''
}

/** Whether a reviewed job can start. Each consent names the exact plan it was given for. */
export function approvable(job: TransferJob, agreed: string, forced: string) {
  if (!job.plan || !job.actions.includes('approve')) return false
  if (job.operation === 'move' && agreed !== job.plan) return false
  return !job.force_move || forced === job.plan
}

/** Percent done, or null while the total is unknown. */
export function progress(job: TransferJob) {
  if (job.status === 'scanning') return null
  if (job.status === 'completed') return 100
  const [done, total] = job.bytes_total
    ? [job.bytes_done, job.bytes_total]
    : [job.files_done, job.files_total]
  if (!total) return null
  // 100 is reserved for a verified, completed job.
  return Math.min(99, Math.max(0, Math.floor((100 * done) / total)))
}

/** What a job did or will do. Skipped and unsupported items are never part of its totals. */
export function summary(job: TransferJob) {
  const [verb, past] = job.operation === 'move' ? ['Move', 'Moved'] : ['Copy', 'Copied']
  const what = [
    job.files_total > 0 && count(job.files_total, 'file'),
    job.folders_total > 0 && count(job.folders_total, 'folder'),
  ]
    .filter(Boolean)
    .join(' and ')
  if (what) return `${job.status === 'completed' ? past : verb} ${what}`
  if (job.status === 'scanning') return `${verb}, counting files`
  return job.unsupported || job.skipped
    ? `${verb}, no files to transfer`
    : `${verb}, no files found`
}

/** Fits a table cell. The year shows only when it is not the current one. */
export function shortTime(at: string, now = new Date()) {
  const date = new Date(at)
  return date.toLocaleString(undefined, {
    year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

/** Done so far, only where it differs from the total. */
export function amounts(job: TransferJob) {
  if (!job.files_total) return []
  if (['scanning', 'review', 'completed'].includes(job.status))
    return [formatBytes(job.bytes_total)]
  return [
    `${job.files_done.toLocaleString()} of ${count(job.files_total, 'file')}`,
    `${formatBytes(job.bytes_done)} of ${formatBytes(job.bytes_total)}`,
  ]
}

export const states: Record<
  TransferState,
  { label: string; variant: 'secondary' | 'info' | 'success' | 'warning' | 'destructive' }
> = {
  scanning: { label: 'Checking files', variant: 'info' },
  review: { label: 'Needs review', variant: 'warning' },
  queued: { label: 'Waiting', variant: 'secondary' },
  running: { label: 'Transferring', variant: 'info' },
  paused: { label: 'Paused', variant: 'secondary' },
  completed: { label: 'Completed', variant: 'success' },
  completed_with_errors: { label: 'Completed with errors', variant: 'warning' },
  failed: { label: 'Failed', variant: 'destructive' },
  canceled: { label: 'Canceled', variant: 'secondary' },
}

// Jobs and their files carry a message from the server. Browsing only has the code.
const reasons: Record<string, string> = {
  native_file: 'Google Docs files must be exported first.',
  shortcut: 'Shortcuts cannot be transferred.',
  not_downloadable: 'The owner does not allow downloading.',
  not_owned: 'Only its owner can move it.',
  move_unsupported: 'This storage cannot remove the original safely.',
  too_large: 'It is larger than the limit.',
  linked: 'It has an active public link.',
  bad_name: 'Its name cannot be used here.',
  pool_file: 'It belongs to a virtual pool. Open the pool to use it.',
  empty_folder: 'Pools do not store empty folders, so it stays at the source.',
  unconfirmed:
    'Removal unconfirmed. Check Trash or the source bucket’s version history for hidden files.',
}
export const reasonLabel = (code: string) =>
  code ? (reasons[code] ?? 'It cannot be transferred.') : ''

/** S3 has no Trash: a versioned bucket keeps the original as an older version. */
export const removal = (google: boolean) =>
  google ? 'moved to Trash' : 'hidden by a delete marker'

export const conflicts: Record<Exclude<TransferItem['conflict'], ''>, string> = {
  file: 'A file with this name exists',
  folder: 'A folder with this name exists',
  type: 'A file and a folder share this name',
  duplicate: 'Several selected items share this name',
}

export const undoItems: Record<Exclude<NonNullable<TransferItem['undo']>, ''>, string> = {
  available: 'Original can be restored',
  pending: 'Restoring original',
  restored: 'Original restored, copy kept',
  blocked: 'Original cannot be restored',
  failed: 'Original not restored',
}

export const compareLabels: Record<CompareStatus, string> = {
  same: 'Same',
  different: 'Different',
  unknown: 'Can’t tell',
  left_only: 'Only here',
  right_only: 'Only here',
}

/** Comparison rows for one pane, optionally without the matching ones. */
export function compareRows(entries: CompareEntry[], side: Side, differences: boolean) {
  return entries.flatMap((entry) => {
    const node = entry[side]
    return node && !(differences && entry.status === 'same') ? [{ node, status: entry.status }] : []
  })
}

const MiB = 1024 * 1024
const speeds = [1, 5, 10, 25, 50, 100].map((n) => n * MiB)
export function speedOptions(current: number | null = null) {
  const values =
    current === null || speeds.includes(current)
      ? speeds
      : [...speeds, current].sort((a, b) => a - b)
  return [
    { value: 'none', label: 'No limit' },
    ...values.map((n) => ({ value: String(n), label: `${formatBytes(n)}/s` })),
  ]
}
export const speedValue = (value: string) => (value === 'none' ? null : Number(value))

export const count = (n: number, one: string, many = one + 's') =>
  `${n.toLocaleString()} ${n === 1 ? one : many}`
