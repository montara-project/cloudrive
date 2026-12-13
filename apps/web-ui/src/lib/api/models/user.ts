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
  general_prefs?: GeneralPrefs
  sharing_prefs?: SharingPrefs
  privacy_prefs?: PrivacyPrefs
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

export type GeneralLanguage = 'en' | 'id' | 'de'
export type GeneralDateFormat = 'long' | 'numeric' | 'iso'

export interface GeneralPrefs {
  language: GeneralLanguage
  date_format: GeneralDateFormat
  time_zone: string
  upload_destination: string
  auto_rename: boolean
  resume_uploads: boolean
  confirm_delete: boolean
}

export type SharingValidDays = 1 | 7 | 30 | 90 | 365 | 0

export interface SharingPrefs {
  anyone_with_link: boolean
  allow_downloads: boolean
  require_password: boolean
  show_file_names: boolean
  valid_days: SharingValidDays
  members_only: boolean
  editors_reshare: boolean
  notify_shares: boolean
}

export interface PrivacyPrefs {
  show_profile: boolean
  appear_in_search: boolean
  share_activity: boolean
  name_on_links: boolean
}
