import { differenceInCalendarDays, format, startOfDay, startOfWeek, subDays } from 'date-fns'

import type { CategoryEntry, S3RecentFile } from '@/lib/api/services/types/s3'

import { fileCategory } from '../dashboard/file-category'

export type RecentEntry = CategoryEntry & {
  bucket: string
  sourceKey: string
  uploader_account_id?: string
  uploader_name?: string
}

export function recentEntry(file: S3RecentFile): RecentEntry {
  const split = file.key.lastIndexOf('/') + 1
  const name = file.key.slice(split)
  return {
    ...file,
    id: file.id ?? '',
    type: file.type ?? 'file',
    prefix: file.key.slice(0, split),
    name,
    category: fileCategory(name, file.content_type),
    account_id: file.storage_account_id,
    account_name: file.bucket || file.account_name || file.storage_account_id,
    sourceKey: file.bucket
      ? 'bucket:' + file.bucket
      : 'account:' + (file.uploader_account_id ?? file.storage_account_id),
  }
}

export const initialFilters = {
  search: '',
  source: '',
  type: '',
  time: '',
  group: 'date',
  order: 'desc',
}
export type RecentFilters = typeof initialFilters

export function recentCutoff(time: string, now: Date) {
  return time ? startOfDay(subDays(now, parseInt(time, 10) - 1)) : null
}

export function recentMatches(files: RecentEntry[], filters: RecentFilters, now: Date) {
  const { source, type, time, order } = filters
  const term = filters.search.trim().toLowerCase()
  const cutoff = recentCutoff(time, now)
  const matches = files.filter((file) => {
    if (source && file.sourceKey !== source) return false
    if (cutoff && !(new Date(file.last_modified) >= cutoff)) return false
    if (
      term &&
      ![file.name, file.prefix, file.account_name, file.uploader_name ?? ''].some((s) =>
        s.toLowerCase().includes(term)
      )
    )
      return false
    if (!type) return true
    if (file.type === 'folder') return type === 'folder'
    return type === 'media' ? ['image', 'video'].includes(file.category) : type === file.category
  })
  // The provider aggregation already returns newest first.
  return order === 'asc' ? matches.reverse() : matches
}

export function recentPeriod(iso: string, today: Date, time = '') {
  const date = new Date(iso)
  if (iso.startsWith('0001-') || !Number.isFinite(+date)) return ['Unknown date', '']
  const days = differenceInCalendarDays(today, date)
  if (days === 0 || days === 1) return [days ? 'Yesterday' : 'Today', format(date, 'EEE, MMM d')]
  const monday = startOfWeek(today, { weekStartsOn: 1 })
  if (days > 0 && date >= monday)
    return ['This week', format(monday, 'MMM d') + ' – ' + format(subDays(today, 2), 'MMM d')]
  const last = subDays(monday, 7)
  if (days > 0 && date >= last) {
    const cutoff = recentCutoff(time, today)
    const start = cutoff && cutoff > last ? cutoff : last
    const end = subDays(monday, 1)
    if (+start === +end) return ['Last week', format(start, 'MMM d')]
    return [
      'Last week',
      format(start, 'MMM d') +
        ' – ' +
        format(end, start.getMonth() === end.getMonth() ? 'd' : 'MMM d'),
    ]
  }
  return [format(date, 'MMMM yyyy'), '']
}
