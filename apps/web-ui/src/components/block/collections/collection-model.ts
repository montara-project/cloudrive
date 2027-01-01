import type { Collection, CollectionItem } from '@/lib/api/models/collection'

export type CollectionSortField = 'updated' | 'name' | 'items'
export type CollectionItemSortField = 'added' | 'name' | 'size'
export type CollectionViewMode = 'list' | 'grid'

const VIEW_STORAGE_KEY = 'collections:view'
const DAY_MS = 24 * 60 * 60 * 1000
const dateFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
})

function timestamp(iso?: string | null): number {
  if (!iso || iso.startsWith('0001-')) return 0
  const parsed = Date.parse(iso)
  return Number.isFinite(parsed) ? parsed : 0
}

export function isValidCollectionDate(iso?: string | null): iso is string {
  return timestamp(iso) > 0
}

export function formatCollectionDate(iso?: string | null, now = Date.now()): string {
  const then = timestamp(iso)
  if (!then) return '-'
  const diffMs = now - then
  if (diffMs >= -120_000 && diffMs < DAY_MS) {
    if (diffMs < 60_000) return 'just now'
    const mins = Math.floor(diffMs / 60_000)
    if (mins < 60) return `${mins} min ago`
    return `${Math.floor(mins / 60)} h ago`
  }
  return dateFormatter.format(new Date(then))
}

export function filterCollections(
  collections: Collection[],
  search: string,
  sort: CollectionSortField,
  asc: boolean
): Collection[] {
  const term = search.trim().toLowerCase()
  const dir = asc ? 1 : -1
  return collections
    .filter((item) => !term || item.name.toLowerCase().includes(term))
    .sort((a, b) => {
      const diff =
        sort === 'name'
          ? a.name.localeCompare(b.name)
          : sort === 'items'
            ? a.item_count - b.item_count
            : timestamp(a.updated_at) - timestamp(b.updated_at)
      return diff * dir || a.name.localeCompare(b.name) || a.id.localeCompare(b.id)
    })
}

export function filterCollectionItems(
  items: CollectionItem[],
  opts: {
    search: string
    account: string
    sort: CollectionItemSortField
    asc: boolean
  }
): CollectionItem[] {
  const term = opts.search.trim().toLowerCase()
  const dir = opts.asc ? 1 : -1
  return items
    .filter(
      (item) =>
        (!opts.account || item.account_id === opts.account) &&
        (!term || item.name.toLowerCase().includes(term))
    )
    .sort((a, b) => {
      const diff =
        opts.sort === 'name'
          ? a.name.localeCompare(b.name)
          : opts.sort === 'size'
            ? (a.size_bytes ?? -1) - (b.size_bytes ?? -1)
            : timestamp(a.created_at) - timestamp(b.created_at)
      return diff * dir || a.name.localeCompare(b.name) || a.id.localeCompare(b.id)
    })
}

export function readCollectionView(): CollectionViewMode {
  if (typeof window === 'undefined') return 'list'
  return window.localStorage.getItem(VIEW_STORAGE_KEY) === 'grid' ? 'grid' : 'list'
}

export function writeCollectionView(mode: CollectionViewMode): void {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(VIEW_STORAGE_KEY, mode)
}
