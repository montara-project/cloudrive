import type { Models } from '@/lib/api/models'

export const DEFAULT_SHARING_PREFS: Models.SharingPrefs = {
  anyone_with_link: true,
  allow_downloads: true,
  require_password: false,
  show_file_names: true,
  valid_days: 30,
  members_only: false,
  editors_reshare: false,
  notify_shares: true,
}

export const VALID_OPTIONS: Array<{ days: Models.SharingValidDays; label: string }> = [
  { days: 1, label: '1d' },
  { days: 7, label: '7d' },
  { days: 30, label: '30d' },
  { days: 90, label: '90d' },
  { days: 365, label: '1y' },
  { days: 0, label: 'Never' },
]

export function resolveSharingPrefs(prefs?: Models.SharingPrefs | null): Models.SharingPrefs {
  return { ...DEFAULT_SHARING_PREFS, ...prefs }
}

export function sameSharingPrefs(a: Models.SharingPrefs, b: Models.SharingPrefs): boolean {
  return (
    a.anyone_with_link === b.anyone_with_link &&
    a.allow_downloads === b.allow_downloads &&
    a.require_password === b.require_password &&
    a.show_file_names === b.show_file_names &&
    a.valid_days === b.valid_days &&
    a.members_only === b.members_only &&
    a.editors_reshare === b.editors_reshare &&
    a.notify_shares === b.notify_shares
  )
}

export function validLabel(days: Models.SharingValidDays): string {
  if (days === 0) return 'Never expires'
  if (days === 365) return '365 days'
  return `${days} days`
}
