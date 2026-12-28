import { subDays } from 'date-fns'

import type { DriveEntry } from '@/lib/api/services/types/s3'

import { externalSource } from '@/lib/category-sources'

import { fileCategory } from '../dashboard/file-category'

export type SortField = 'name' | 'size' | 'modified'
export type SortOrder = { field: SortField; direction: 'asc' | 'desc' }
export function sortEntries(entries: DriveEntry[], { field, direction }: SortOrder) {
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
  return [...entries].sort((a, b) => {
    if (a.type !== b.type) return a.type === 'folder' ? -1 : 1
    const name = collator.compare(a.name, b.name)
    if (a.type === 'folder' && field !== 'name') return name
    const value =
      field === 'name'
        ? name
        : field === 'size'
          ? a.size - b.size
          : Date.parse(a.last_modified) - Date.parse(b.last_modified)
    return (direction === 'asc' ? value : -value) || name
  })
}

const outside = (entry: DriveEntry) => entry.read_only || entry.unlinked || externalSource(entry)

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

// Keep listing IDs (including shortcuts), never the resolved IDs returned by file previews.
export function visibleFilePaths(groups: { entries: DriveEntry[] }[], trail: string) {
  return groups.flatMap(({ entries }) =>
    entries
      .filter((entry) => entry.type === 'file' && entry.id)
      .map((entry) => trail + '.' + entry.id)
  )
}
