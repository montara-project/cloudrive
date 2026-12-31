import type { NotificationPrefs, User } from '@/lib/api/models/user'

const defaults: NotificationPrefs = {
  file_shared: true,
  link_opened: true,
  storage_alert: true,
  weekly_digest: false,
  product_news: false,
  digest: 'weekly',
}

export const topicGroups = [
  {
    title: 'Files and storage',
    topics: [
      ['file_shared', 'Files shared with me', 'When someone shares a file with you.'],
      ['link_opened', 'Shared links opened', 'When someone opens a link you shared.'],
      ['storage_alert', 'Storage alerts', 'When your storage space is running low.'],
    ],
  },
  {
    title: 'Summaries and news',
    topics: [
      ['weekly_digest', 'Weekly summary', 'A recap of your file activity each week.'],
      ['product_news', 'Product news', 'New features and improvements to Cloudrive.'],
    ],
  },
] as const

export const frequencies = [
  ['immediately', 'Immediately', 'One email for each update'],
  ['daily', 'Daily', 'One digest per day'],
  ['weekly', 'Weekly', 'One digest per week'],
] as const

const topics = topicGroups.flatMap((group) => [...group.topics])

export function resolvePrefs(prefs?: Partial<NotificationPrefs> | null): NotificationPrefs {
  return { ...defaults, ...prefs }
}

export function preferenceSummary(value: NotificationPrefs, saved: NotificationPrefs) {
  const changed: string[] = topics
    .filter(([key]) => saved[key] !== value[key])
    .map(([, label]) => label)
  if (value.digest !== saved.digest) changed.push('Email frequency')
  const count = topics.filter(([key]) => value[key]).length
  return { changed, selected: `${count} of ${topics.length} topics selected` }
}

// PATCH /v1/me also replaces all five editable profile fields.
export function notificationPayload(user: User, prefs: NotificationPrefs) {
  return {
    first_name: user.first_name,
    last_name: user.last_name ?? '',
    job_title: user.job_title ?? '',
    bio: user.bio ?? '',
    phone: user.phone ?? '',
    notification_prefs: prefs,
  }
}
