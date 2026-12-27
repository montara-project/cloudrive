import type { Models } from '@/lib/api/models'

export const DEFAULT_PREFS: Models.NotificationPrefs = {
  file_shared: true,
  link_opened: true,
  storage_alert: true,
  weekly_digest: false,
  product_news: false,
  digest: 'weekly',
}

export function resolvePrefs(prefs?: Models.NotificationPrefs | null): Models.NotificationPrefs {
  return { ...DEFAULT_PREFS, ...prefs }
}

export function samePrefs(a: Models.NotificationPrefs, b: Models.NotificationPrefs): boolean {
  return (
    a.file_shared === b.file_shared &&
    a.link_opened === b.link_opened &&
    a.storage_alert === b.storage_alert &&
    a.weekly_digest === b.weekly_digest &&
    a.product_news === b.product_news &&
    a.digest === b.digest
  )
}
