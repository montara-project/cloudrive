import type { ISO8601DateString } from '@cloudrive/shared/types'

export interface Provider {
  id: string
  slug: string
  name: string
  protocol: string
  connect_restricted?: boolean
  auth_type: string
  oauth?: { configured: boolean; redirect_uri: string }
  capabilities?: Record<string, unknown>
  is_active: boolean
  deleted_at?: ISO8601DateString | null
  created_at: ISO8601DateString
  updated_at: ISO8601DateString
}
