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
