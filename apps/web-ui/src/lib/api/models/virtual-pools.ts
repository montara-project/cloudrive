// Mirrors contract-api.md.
export type VirtualPolicy = 'priority' | 'most_free' | 'round_robin' | 'rules'

/** Conditions are combined with AND, bounds are inclusive. The first matching rule wins. */
export type VirtualRule = {
  prefix?: string
  extensions?: string[]
  min_bytes?: number
  max_bytes?: number
  account_id: string
}

export type VirtualMember = {
  account_id: string
  display_name: string
  email: string | null
  provider: string
  status: 'ok' | 'unavailable' | 'disconnected'
  /** The lowest number is tried first. */
  priority: number
  reserve_bytes: number
  limit_bytes: number | null
  /** Bytes this pool stores on the account, pending writes included. */
  used_bytes: number
  /** Room this pool still has there. Null is unknown: only the detail call asks the provider. */
  free_bytes: number | null
}

export type VirtualPool = {
  id: string
  name: string
  policy: VirtualPolicy
  rules: VirtualRule[]
  members: VirtualMember[]
  created_at: string
  updated_at: string
}

/** Folders exist only as prefixes of file keys. Their key ends in "/". */
export type VirtualEntry = {
  type: 'folder' | 'file'
  key: string
  name: string
  size: number | null
  content_type: string
  modified_at: string | null
}

export type VirtualFiles = { data: VirtualEntry[]; metadata: { next_cursor: string | null } }
