import type { PrivacyPrefs, User } from '@/lib/api/models/user'

export function resolvePrivacyPrefs(prefs?: Partial<PrivacyPrefs> | null): PrivacyPrefs {
  return {
    show_profile: prefs?.show_profile ?? true,
    appear_in_search: prefs?.appear_in_search ?? true,
    share_activity: prefs?.share_activity ?? false,
    name_on_links: prefs?.name_on_links ?? true,
  }
}

const labels = {
  show_profile: 'Profile visibility',
  appear_in_search: 'Member search',
  share_activity: 'Activity status',
  name_on_links: 'Name on public links',
}

export function privacyChanges(value: PrivacyPrefs, saved: PrivacyPrefs) {
  return (Object.keys(labels) as (keyof PrivacyPrefs)[])
    .filter((key) => value[key] !== saved[key])
    .map((key) => labels[key])
}

export function privacyPayload(user: User, prefs: PrivacyPrefs) {
  return {
    first_name: user.first_name,
    last_name: user.last_name ?? '',
    job_title: user.job_title ?? '',
    bio: user.bio ?? '',
    phone: user.phone ?? '',
    privacy_prefs: prefs,
  }
}
