import type { DriveEntry } from '@/lib/api/services/types/s3'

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
