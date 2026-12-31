import type { ISO8601DateString } from '@cloudrive/shared/types'

export type StorageAccountStatus =
  | 'pending_auth'
  | 'active'
  | 'expired'
  | 'revoked'
  | 'error'
  | string

export interface StorageAccount {
  id: string
  organization_id: string
  workspace_id: string
  provider_id: string
  owner_user_id: string
  display_name: string
  account_email?: string
  external_account_id: string
  usage?: {
    used_bytes: number
    total_bytes: number | null
    partial: boolean
    quota_group?: string
    checked_at: string
  }
  source?: { endpoint: string; bucket: string; region: string; insecure?: boolean }
  folder_source?: {
    host?: string
    share?: string
    port?: string
    domain?: string
    subfolder?: string
  }
  settings?: Record<string, unknown>
  status: StorageAccountStatus
  last_synced_at?: ISO8601DateString | null
  deleted_at?: ISO8601DateString | null
  created_at: ISO8601DateString
  updated_at: ISO8601DateString
}
