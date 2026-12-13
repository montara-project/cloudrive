import type { ISO8601DateString } from '@cloudrive/shared/types'

export type UserRole = 'super_user' | 'user'

export interface User {
  id: string
  email: string
  first_name: string
  last_name?: string
  image?: string
  job_title?: string
  bio?: string
  phone?: string
  notification_prefs?: NotificationPrefs
  role: UserRole
  created_at: ISO8601DateString
  updated_at: ISO8601DateString
}

export type NotificationDigest = 'immediately' | 'daily' | 'weekly'

export interface NotificationPrefs {
  file_shared: boolean
  link_opened: boolean
  storage_alert: boolean
  weekly_digest: boolean
  product_news: boolean
  digest: NotificationDigest
}
