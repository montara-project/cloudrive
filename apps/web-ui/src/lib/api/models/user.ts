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
  role: UserRole
  created_at: ISO8601DateString
  updated_at: ISO8601DateString
}
