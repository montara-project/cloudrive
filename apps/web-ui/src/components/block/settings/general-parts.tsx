import type { Models } from '@/lib/api/models'

export const DEFAULT_GENERAL_PREFS: Models.GeneralPrefs = {
  language: 'en',
  date_format: 'long',
  time_zone: 'Asia/Jakarta',
  upload_destination: '',
  auto_rename: true,
  resume_uploads: true,
  confirm_delete: true,
}

export const LANGUAGES: Array<Models.GeneralLanguage> = ['en', 'id', 'de']

export const LANGUAGE_NAMES: Record<Models.GeneralLanguage, string> = {
  en: 'English (US)',
  id: 'Bahasa Indonesia',
  de: 'Deutsch',
}

export const MODIFIED_WORD: Record<Models.GeneralLanguage, string> = {
  en: 'Modified',
  id: 'Diubah',
  de: 'Geändert',
}

export const TIME_ZONES: Array<{ value: string; label: string }> = [
  { value: 'Asia/Jakarta', label: 'Asia / Jakarta (GMT+7)' },
  { value: 'Asia/Singapore', label: 'Asia / Singapore (GMT+8)' },
  { value: 'Asia/Tokyo', label: 'Asia / Tokyo (GMT+9)' },
  { value: 'Europe/London', label: 'Europe / London (GMT+0)' },
  { value: 'Europe/Berlin', label: 'Europe / Berlin (GMT+1)' },
  { value: 'America/New_York', label: 'America / New York (GMT-5)' },
  { value: 'America/Los_Angeles', label: 'America / Los Angeles (GMT-8)' },
  { value: 'UTC', label: 'UTC' },
]

export const DATE_FORMATS: Array<Models.GeneralDateFormat> = ['long', 'numeric', 'iso']

/** Fixed specimen instant: 11 Dec 2026, 09:12 in Asia/Jakarta (02:12 UTC),
 *  the exact moment the Pen specimen row shows. */
export const SPECIMEN_DATE = new Date('2026-12-11T02:12:00Z')

export function resolveGeneralPrefs(prefs?: Models.GeneralPrefs | null): Models.GeneralPrefs {
  return { ...DEFAULT_GENERAL_PREFS, ...prefs }
}

const labels = {
  language: 'Language',
  date_format: 'Date format',
  time_zone: 'Time zone',
  upload_destination: 'Upload destination',
  auto_rename: 'Duplicate handling',
  resume_uploads: 'Resume interrupted uploads',
  confirm_delete: 'Deletion confirmation',
} satisfies Record<keyof Models.GeneralPrefs, string>

export function changedPreferences(value: Models.GeneralPrefs, saved: Models.GeneralPrefs) {
  return (Object.keys(labels) as (keyof Models.GeneralPrefs)[])
    .filter((key) => value[key] !== saved[key])
    .map((key) => labels[key])
}

export function destinationOptions(
  workspaces: Models.Workspace[],
  workspace: Models.Workspace | undefined,
  current: string
) {
  const isCurrent = !!workspace && (current === workspace.id || current === workspace.slug)
  const options = [
    {
      value: isCurrent ? current : '',
      label: (workspace?.name || 'Current workspace') + ' / Inbox',
    },
  ]
  for (const w of workspaces) {
    if (w.id === workspace?.id) continue
    options.push({ value: w.id === current ? w.id : w.slug || w.id, label: w.name + ' / Inbox' })
  }
  if (current && !options.some((o) => o.value === current))
    options.push({ value: current, label: current })
  return options
}

export function formatSpecimenDate(
  date: Date,
  format: Models.GeneralDateFormat,
  timeZone: string
): string {
  const locale = format === 'iso' ? 'en-CA' : 'en-GB'
  try {
    if (format === 'long') {
      return new Intl.DateTimeFormat(locale, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone,
      }).format(date)
    }
    if (format === 'numeric') {
      return new Intl.DateTimeFormat('en-US', {
        month: '2-digit',
        day: '2-digit',
        year: 'numeric',
        timeZone,
      }).format(date)
    }
    return new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone,
    }).format(date)
  } catch {
    return format === 'iso' ? '2026-12-11' : format === 'numeric' ? '12/11/2026' : '11 Dec 2026'
  }
}

export function formatSpecimenTime(date: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone,
    }).format(date)
  } catch {
    return '09:12'
  }
}
