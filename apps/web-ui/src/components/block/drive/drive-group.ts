import { differenceInCalendarDays } from 'date-fns'

import type { DriveEntry } from '@/lib/api/services/types/s3'

import { providerTitle } from '@/components/layout/account-name'

import { fileCategory } from '../dashboard/file-category'

export const labels = {
  folders: 'Folders',
  pdf: 'PDF',
  document: 'Documents',
  spreadsheet: 'Spreadsheets',
  presentation: 'Presentations',
  archive: 'Archives',
  image: 'Images',
  video: 'Videos',
  audio: 'Audio',
  code: 'Code',
  other: 'Other',
}
export const modes = ['none', 'account', 'provider', 'type', 'date'] as const
export type GroupMode = (typeof modes)[number]
const dates = ['Folders', 'Today', 'Last 7 days', 'Last 30 days', 'Older']

export function groupEntries(
  entries: DriveEntry[],
  mode: GroupMode,
  now = new Date()
): { key?: string; label: string; entries: DriveEntry[] }[] {
  if (mode === 'none') return [{ label: '', entries }]
  const groups = new Map<string, DriveEntry[]>()
  function label(e: DriveEntry) {
    if (mode === 'account') return e.account_name
    if (mode === 'provider') return e.provider_slug || 'Other'
    if (e.type === 'folder') return labels.folders
    if (mode === 'type') return labels[fileCategory(e.name, e.content_type)]
    const days = differenceInCalendarDays(now, new Date(e.last_modified))
    return dates[days <= 0 ? 1 : days < 7 ? 2 : days < 30 ? 3 : 4]
  }
  for (const entry of entries) {
    const name = label(entry)
    if (!groups.has(name)) groups.set(name, [])
    groups.get(name)?.push(entry)
  }
  const order =
    mode === 'date' ? dates : mode === 'type' ? Object.values(labels) : [...groups.keys()]
  return order.flatMap((label) => {
    const items = groups.get(label)
    if (items && mode === 'provider')
      return [{ key: label, label: providerTitle(label) || label, entries: items }]
    return items ? [{ label, entries: items }] : []
  })
}
