import { subDays, differenceInCalendarDays, format } from 'date-fns'

import type { Pool } from '@/lib/api/models/pools'
import type { DriveEntry } from '@/lib/api/services/types/s3'

import { externalSource } from '@/lib/category-sources'

import { fileCategory } from '../dashboard/file-category'
import { format as previewFormat } from './preview-format'

export type SortField = 'name' | 'size' | 'modified'
export type SortOrder = { field: SortField; direction: 'asc' | 'desc' }
function modifiedTime(value: string) {
  const time = Date.parse(value)
  return Number.isFinite(time) && !value.startsWith('0001-') ? time : -Infinity
}

export function categoryDay(value: string, today = new Date()) {
  const time = modifiedTime(value)
  if (!Number.isFinite(time)) return 'Unknown date'
  const days = differenceInCalendarDays(today, time)
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : format(time, 'MMM d, yyyy')
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

export function sortEntries<T extends DriveEntry>(entries: T[], { field, direction }: SortOrder) {
  return [...entries].sort((a, b) => {
    if (a.type !== b.type) return a.type === 'folder' ? -1 : 1
    const name = collator.compare(a.name, b.name)
    if (a.type === 'folder' && field !== 'name') return name
    const value =
      field === 'name'
        ? name
        : field === 'size'
          ? a.size - b.size
          : modifiedTime(a.last_modified) - modifiedTime(b.last_modified)
    return (direction === 'asc' ? value : -value) || name
  })
}

const outside = (entry: DriveEntry) => entry.read_only || entry.unlinked || externalSource(entry)

// The API reads shared files by Google ID. It refuses unlinked files, and
// Google refuses files whose owner turned off downloads.
export const externalReadable = (entry: DriveEntry) =>
  (entry.source === 'shared_with_me' || entry.source === 'shared_drive') &&
  entry.provider_slug === 'google_drive' &&
  !!entry.id &&
  entry.type === 'file' &&
  !entry.shortcut &&
  !entry.no_download &&
  !!previewFormat(entry).download

// Several accounts can list the same Google file. Keep one row per Google ID,
// from an account that holds it in My Drive when there is one.
export function collapseGoogleCopies<T extends DriveEntry>(entries: T[]) {
  const rows = new Map<string | T, T>()
  for (const entry of entries) {
    const key = entry.provider_slug === 'google_drive' && entry.id ? entry.id : entry
    const kept = rows.get(key)
    if (!kept || (outside(kept) && !outside(entry))) rows.set(key, entry)
  }
  return [...rows.values()]
}

// Splits off the root folders and shortcuts that a virtual drive already stands for.
// Only the exact folder ID counts, and only in accounts that can open the drive.
export function splitPoolEntries<T extends DriveEntry>(entries: T[], pools: Pool[]) {
  const usable = new Map(
    pools
      .filter((pool) => pool.health !== 'unavailable')
      .map((pool) => [
        pool.folder_id,
        {
          id: pool.id,
          accounts: new Set(
            pool.members
              .filter(({ status }) => status === 'ok' || status === 'read_only')
              .map((member) => member.account_id)
          ),
        },
      ])
  )
  const rest: T[] = []
  const shortcuts = new Map<string, number>()
  for (const entry of entries) {
    const target = entry.shortcut ? entry.shortcut_target_id : entry.id
    const pool =
      entry.provider_slug === 'google_drive' && entry.type === 'folder' && target
        ? usable.get(target)
        : undefined
    if (!pool?.accounts.has(entry.account_id)) rest.push(entry)
    else if (entry.shortcut) shortcuts.set(pool.id, (shortcuts.get(pool.id) ?? 0) + 1)
  }
  return { rest, shortcuts, hidden: entries.length - rest.length }
}

export function matchingEntries(
  entries: DriveEntry[],
  type: string,
  time: string,
  sort: SortOrder
) {
  const cutoff = subDays(new Date(), time === 'today' ? 1 : time === '7d' ? 7 : 30)
  const matching = entries.filter((e) => {
    if (e.type === 'folder') return type === 'all' || type === 'folders'
    return (
      (time === 'all' || new Date(e.last_modified) > cutoff) &&
      (type === 'all' || fileCategory(e.name, e.content_type) === type)
    )
  })
  return sortEntries(matching, sort)
}

// Default view: rows already arrive in backend order, so keep them as-is.
export function displayEntries(
  entries: DriveEntry[],
  type: string,
  time: string,
  sort: SortOrder,
  backendOrder: boolean
) {
  return backendOrder ? entries : matchingEntries(entries, type, time, sort)
}

// Keep listing IDs (including shortcuts), never the resolved IDs returned by file previews.
export function visibleFilePaths(groups: { entries: DriveEntry[] }[], trail: string) {
  return groups.flatMap(({ entries }) =>
    entries
      .filter((entry) => entry.type === 'file' && entry.id)
      .map((entry) => trail + '.' + entry.id)
  )
}

export function canSelect(entry: DriveEntry) {
  return !entry.unlinked && (!entry.read_only || !!entry.shortcut)
}

export const pageSize = 25

// 25-row batches only in the default view; other views fetch 200 and slice locally.
export function listBatchSize(sort: SortOrder, type: string, time: string, group: string) {
  const backendOrder =
    sort.field === 'modified' &&
    sort.direction === 'desc' &&
    type === 'all' &&
    time === 'all' &&
    group === 'none'
  return backendOrder ? pageSize : 200
}

export function filePage(count: number, requested: number) {
  const page = Math.max(0, Math.min(requested, Math.ceil(count / pageSize) - 1))
  const start = page * pageSize
  return { page, start, end: Math.min(start + pageSize, count) }
}

export function selectRange(ids: string[], anchor: string, id: string, checked: Set<string>) {
  const next = new Set(checked)
  const start = ids.indexOf(anchor)
  const end = ids.indexOf(id)
  if (end < 0) return next
  const range = start < 0 ? [id] : ids.slice(Math.min(start, end), Math.max(start, end) + 1)
  for (const key of range) {
    if (checked.has(id)) next.delete(key)
    else next.add(key)
  }
  return next
}
