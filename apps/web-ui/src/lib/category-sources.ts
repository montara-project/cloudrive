import type {
  CategoryEntry,
  CategorySource,
  DriveEntry,
  SourceProgress,
} from './api/services/types/s3'

export const sourceLabels = {
  my_drive: 'My Drive',
  shared_drive: 'Shared Drives',
  shared_with_me: 'Shared with me',
  unlinked: 'Unlinked',
} as const

export const categorySources = Object.keys(sourceLabels) as CategorySource[]

export function originLabel(item: {
  source: CategorySource
  drive_name?: string
  drive_id?: string
}) {
  const drive = item.drive_name || item.drive_id
  return item.source === 'shared_drive' && drive
    ? 'Shared Drive · ' + drive
    : sourceLabels[item.source]
}

export function sharedDrives(sources?: SourceProgress[]) {
  const drives = new Map<string, string>()
  for (const { source, drive_id, drive_name } of sources ?? []) {
    if (source === 'shared_drive' && drive_id)
      drives.set(drive_id, drive_name || drives.get(drive_id) || drive_id)
  }
  const seen = new Set<string>()
  const repeated = new Set<string>()
  for (const name of drives.values()) {
    if (seen.has(name)) repeated.add(name)
    seen.add(name)
  }
  for (const [id, name] of drives) if (repeated.has(name)) drives.set(id, name + ' · ' + id)
  return drives
}

export function externalSource(file: DriveEntry) {
  return file.source && file.source !== 'my_drive' ? file.source : undefined
}

export function googleFileLink(file: CategoryEntry) {
  if (!externalSource(file) || file.provider_slug !== 'google_drive' || !file.id?.trim()) return
  return 'https://drive.google.com/open?' + new URLSearchParams({ id: file.id })
}

export const sourceSearch = {
  my_drive: 'Search My Drive by file name',
  shared_drive: 'Search shared drives by file name',
  shared_with_me: 'Search files shared with me',
  unlinked: 'Search unlinked files',
}

export function sourceStats(
  source: CategorySource,
  sources: SourceProgress[] = [],
  drive?: string
) {
  const streams = sources.filter((s) => s.source === source && (!drive || s.drive_id === drive))
  const count = new Set(
    streams.map((s) => (source === 'shared_drive' ? s.drive_id : s.account_id)).filter(Boolean)
  ).size
  // Report the oldest completed scan so a fresh account cannot mask stale ones.
  let oldest = Infinity
  for (const s of streams) {
    if (!s.indexed || s.indexing || s.failure || !s.updated_at) return { count }
    oldest = Math.min(oldest, Date.parse(s.updated_at))
  }
  return { count, indexedAt: Number.isFinite(oldest) ? new Date(oldest).toISOString() : undefined }
}
