import type { DriveEntry } from '@/lib/api/services/types/s3'

type Account = { id: string; display_name?: string; account_email?: string }
export function accountLabels(accounts: Account[]) {
  const names = accounts.map((a) => a.display_name?.trim() || a.account_email?.trim() || 'Account')
  return new Map(
    accounts.map((a, i) => {
      const name = names[i]
      const duplicates = accounts.filter((_, index) => names[index] === name)
      if (duplicates.length === 1 && name !== 'Account') return [a.id, name]
      let length = 6
      while (
        length < a.id.length &&
        duplicates.some(
          (other) => other.id !== a.id && other.id.slice(-length) === a.id.slice(-length)
        )
      )
        length++
      return [a.id, name + ' · ' + a.id.slice(-length)]
    })
  )
}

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
