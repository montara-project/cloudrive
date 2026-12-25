import { cn } from '@cloudrive/shared/lib'
import { Switch } from '@cloudrive/shared/ui'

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

/** The specimen word each language uses for the row's verb (Pen chips). */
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

export function sameGeneralPrefs(a: Models.GeneralPrefs, b: Models.GeneralPrefs): boolean {
  return (
    a.language === b.language &&
    a.date_format === b.date_format &&
    a.time_zone === b.time_zone &&
    a.upload_destination === b.upload_destination &&
    a.auto_rename === b.auto_rename &&
    a.resume_uploads === b.resume_uploads &&
    a.confirm_delete === b.confirm_delete
  )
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

export function PartBadge({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center rounded-full bg-[#0f172b] px-2 py-0.5 font-geist-mono text-[10.5px] font-bold tracking-wide text-white dark:bg-zinc-200 dark:text-zinc-950">
      {children}
    </span>
  )
}

export function SectionKey({
  className,
  children,
}: {
  className?: string
  children: React.ReactNode
}) {
  return (
    <span className={cn('font-geist-mono text-[10.5px] font-bold tracking-[0.8px]', className)}>
      {children}
    </span>
  )
}

export function ToggleRow({
  label,
  checked,
  onCheckedChange,
}: {
  label: string
  checked: boolean
  onCheckedChange: (value: boolean) => void
}) {
  return (
    <div className="flex items-center gap-2.5 rounded-[10px] border border-border bg-white px-3 py-2.5 shadow-xs dark:bg-card">
      <span className="min-w-0 flex-1 truncate text-[12.5px] font-bold">{label}</span>
      <Switch
        checked={checked}
        onCheckedChange={onCheckedChange}
        aria-label={label}
        className="h-5 w-9 shrink-0 data-[state=checked]:bg-primary data-[state=unchecked]:bg-[#cbd5e1]"
      />
    </div>
  )
}
