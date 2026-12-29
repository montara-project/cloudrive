import type { DriveEntry } from '@/lib/api/services/types/s3'

import type { RecentEntry, RecentFilters } from './recent-display'

import { fileCategory } from '../dashboard/file-category'
import { sortEntries } from './drive-display'
import { recentMatches } from './recent-display'
import { starredId, workspaceStars } from './starred-store'

export function bookmark(entry: DriveEntry, names: ReadonlyMap<string, string>): RecentEntry {
  return {
    ...entry,
    prefix: entry.prefix ?? '',
    account_name: names.get(entry.account_id) ?? entry.account_name,
    category: fileCategory(entry.name, entry.content_type),
    bucket: '',
    sourceKey: entry.account_id,
  }
}

export function starredItems(entries: RecentEntry[], filters: RecentFilters, now: Date) {
  const field = filters.order === 'name' || filters.order === 'size' ? filters.order : 'modified'
  const sorted = sortEntries(recentMatches(entries, filters, now), {
    field,
    direction: filters.order === 'asc' || field === 'name' ? 'asc' : 'desc',
  })
  return {
    folders: sorted.filter((e) => e.type === 'folder'),
    files: sorted.filter((e) => e.type === 'file'),
  }
}

export function setDeviceStar(wsId: string, entry: DriveEntry, active: boolean) {
  const id = starredId(entry.account_id, entry.name, entry.prefix, entry.type)
  const store = workspaceStars(wsId)
  if (store.getSnapshot().includes(id) !== active) store.toggle(id)
}
