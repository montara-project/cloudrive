import type { Models } from '@/lib/api/models'

export const DEFAULT_PRIVACY_PREFS: Models.PrivacyPrefs = {
  show_profile: true,
  appear_in_search: true,
  share_activity: false,
  name_on_links: true,
}

export function resolvePrivacyPrefs(prefs?: Models.PrivacyPrefs | null): Models.PrivacyPrefs {
  return { ...DEFAULT_PRIVACY_PREFS, ...prefs }
}

export function samePrivacyPrefs(a: Models.PrivacyPrefs, b: Models.PrivacyPrefs): boolean {
  return (
    a.show_profile === b.show_profile &&
    a.appear_in_search === b.appear_in_search &&
    a.share_activity === b.share_activity &&
    a.name_on_links === b.name_on_links
  )
}

export type PrivacyKey = keyof Models.PrivacyPrefs

export const TOGGLES: Array<{
  key: PrivacyKey
  marker: string
  title: string
  help: string
}> = [
  {
    key: 'show_profile',
    marker: '1',
    title: 'Show my profile to workspace members',
    help: "Name and photo appear in WS 1's member list.",
  },
  {
    key: 'appear_in_search',
    marker: '2',
    title: 'Appear in search results',
    help: 'Findable by email inside Montara.',
  },
  {
    key: 'share_activity',
    marker: '3',
    title: 'Share activity status',
    help: "Others see when you're editing a file.",
  },
  {
    key: 'name_on_links',
    marker: '4',
    title: 'Show my name on public links',
    help: 'Visitors see "Shared by Linda B."',
  },
]

export type ViewerKind = 'member' | 'outside' | 'visitor' | 'support'

export const VIEWERS: Array<{ kind: ViewerKind; label: string }> = [
  { kind: 'member', label: 'Jamal · WS 1 member' },
  { kind: 'outside', label: 'Montara, outside WS 1' },
  { kind: 'visitor', label: 'Public link visitor' },
  { kind: 'support', label: 'Cloudrive support' },
]

/** Numbered marker chip (Pen `Marker N`, 22x22). Grey when its toggle is off. */
export function Marker({ n, active }: { n: string; active: boolean }) {
  return (
    <span
      className={
        active
          ? 'flex size-[22px] shrink-0 items-center justify-center rounded-md bg-primary text-[11px] font-bold text-primary-foreground'
          : 'flex size-[22px] shrink-0 items-center justify-center rounded-md bg-muted text-[11px] font-bold text-muted-foreground'
      }
      aria-hidden="true"
    >
      {n}
    </span>
  )
}
