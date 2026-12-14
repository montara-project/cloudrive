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

/** Expiry date a link made today gets (Pen: "10 Jan 2027" for 30 days). */
export function expiryDate(days: Models.SharingValidDays, from = new Date()): Date | null {
  if (days === 0) return null
  const d = new Date(from)
  d.setDate(d.getDate() + days)
  return d
}

export function formatExpiry(days: Models.SharingValidDays, from = new Date()): string {
  const d = expiryDate(days, from)
  if (!d) return 'never expires'
  return d.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' })
}

export const TICKET_CODE = 'k7Qm2x'
export const TICKET_URL = `cloudrive.app/s/${TICKET_CODE}`

/** Ticket field tag chip shown on the visitor specimen (e.g. FILE NAMES). */
export function TicketTag({ label }: { label: string }) {
  return (
    <span className="shrink-0 rounded-md bg-[#e8f1fd] px-[7px] py-[2px] font-geist-mono text-[9.5px] font-bold tracking-[0.4px] text-[#0b5fae]">
      {label}
    </span>
  )
}
