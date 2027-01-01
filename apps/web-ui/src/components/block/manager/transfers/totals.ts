import { formatBytes } from '@cloudrive/shared/lib'

import type { CapacityAccount } from '@/lib/api/dtos/manager-capacity'
import type { TransferNode } from '@/lib/api/dtos/transfer-center'

import { failures, quotaNote } from '../overview-model'
import { count, MAX_ITEMS, nodeKey, type Picked } from './model'

type Row = { node: TransferNode }

/** What "Select all shown" picks: drawn rows that can be transferred, up to one batch. */
export const selectable = (rows: Row[]) =>
  rows.flatMap(({ node }) => (node.unsupported ? [] : [node])).slice(0, MAX_ITEMS)

/** Drops picks that are no longer on screen or usable, and takes current details for the rest. */
export function shownSelection(rows: Row[], picked: Picked[]) {
  const keys = new Set(picked.map(nodeKey))
  return rows.flatMap(({ node }) => (!node.unsupported && keys.has(nodeKey(node)) ? [node] : []))
}

/** Known bytes of a selection. `exact` is false while folders or unknown sizes are left out. */
export function totals(items: Pick<Picked, 'folder' | 'size'>[]) {
  const files = items.filter((item) => !item.folder)
  const sized = files.flatMap((item) => (item.size === null ? [] : [item.size]))
  const folders = items.length - files.length
  const unknown = files.length - sized.length
  return {
    bytes: sized.reduce((sum, size) => sum + size, 0),
    exact: !folders && !unknown,
    text: [
      sized.length > 0 && formatBytes(sized.reduce((sum, size) => sum + size, 0)),
      unknown > 0 && `${count(unknown, 'file')} of unknown size`,
      folders > 0 && `${count(folders, 'folder')} not sized yet`,
    ]
      .filter(Boolean)
      .join(' + '),
  }
}

/** The newest known space above the reserve. A job's own reading is as old as the job. */
export function destinationSpace(
  account?: CapacityAccount,
  scan?: { bytes: number | null; at: string }
) {
  const stored =
    account?.available_bytes != null && account.measured_at
      ? { bytes: account.available_bytes, at: account.measured_at }
      : undefined
  const scanned = scan && scan.bytes !== null ? { bytes: scan.bytes, at: scan.at } : undefined
  if (stored && scanned) return Date.parse(stored.at) > Date.parse(scanned.at) ? stored : scanned
  return scanned ?? stored
}

/** Why the space is unknown. Unknown is never shown as zero or as unlimited. */
export function unknownSpace(account?: CapacityAccount) {
  if (!account) return 'No measurement for this account.'
  if (account.failure) return failures[account.failure]
  if (!account.measured_at) return 'This account has not been measured yet.'
  if (account.quota_kind === 'none') return 'This storage does not report a limit.'
  return quotaNote(account, []) || 'The provider did not report the free space.'
}

export function remaining(available: number, bytes: number, exact: boolean) {
  if (bytes > available) return `Not enough space: ${formatBytes(bytes - available)} short`
  return `${exact ? 'About' : 'At most'} ${formatBytes(available - bytes)}`
}

/** A move never frees space at once: Trash and older versions still count. */
export function freedNote(move: boolean, google: boolean) {
  if (!move) return 'The originals stay where they are.'
  return google
    ? 'Originals go to Trash, which still uses storage until it is emptied.'
    : 'Originals stay as older versions, which use storage until the bucket removes them.'
}

/** Project usage after a successful transfer and, for moves, removal of retained originals. */
export function projectedUsage(
  from: CapacityAccount | undefined,
  to: CapacityAccount | undefined,
  bytes: number,
  move: boolean
) {
  if (
    !from ||
    !to ||
    from.quota_group === to.quota_group ||
    [from, to].some(
      (a) =>
        a.failure ||
        a.partial ||
        a.total_bytes === null ||
        a.quota_kind === 'organization' ||
        a.quota_kind === 'unverified'
    ) ||
    from.used_bytes === null ||
    to.used_bytes === null
  )
    return
  return {
    source: [from.used_bytes, move ? Math.max(0, from.used_bytes - bytes) : from.used_bytes],
    destination: [to.used_bytes, to.used_bytes + bytes],
  }
}
