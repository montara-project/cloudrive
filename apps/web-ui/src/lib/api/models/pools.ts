export type PoolMemberStatus =
  | 'ok'
  | 'read_only'
  | 'denied'
  | 'missing'
  | 'quota'
  | 'unavailable'
  | 'timeout'
  | 'identity_changed'
  | 'owner_changed'
  | 'disconnected'
  | 'unchecked'

// null means Google did not report a value. It never means zero.
export type PoolCapacity = {
  total_bytes: number | null
  used_bytes: number | null
  free_bytes: number | null
}
type Person = { name: string; email: string }

export type PoolMember = PoolCapacity & {
  account_id: string
  display_name: string
  email: string | null
  role: 'owner' | 'member'
  status: PoolMemberStatus
  can_upload: boolean
  checked_at: string | null
}

/** Where new files go first. Accounts without room are skipped. */
export type PoolRouting = {
  strategy: 'most_free' | 'priority' | 'size_route'
  account_ids: string[]
  min_size_bytes: number
  file_types: string[]
}

export type Pool = {
  id: string
  name: string
  folder_id: string
  folder_name: string
  folder_owner: Person | null
  owner_account_id: string
  health: 'healthy' | 'degraded' | 'unavailable' | 'unchecked'
  capacity: PoolCapacity & { known_accounts: number; unknown_accounts: number }
  upload_routing: PoolRouting
  members: PoolMember[]
}

export type PoolLocation = {
  account_id: string
  folder_id: string
  id: string
  path: string
  shortcut: boolean
}

export type PoolLocations = { locations: PoolLocation[]; partial: boolean }

export type PoolFolder = {
  folder_id: string
  name: string
  owner: Person | null
  owned_by_me: boolean
}

export type PoolSuggestion = {
  folder_id: string
  name: string
  owner: Person | null
  owner_account_count: number
  member_account_count: number
  eligible_account_count: number
}

export type PoolSuggestionAccountStatus = PoolMemberStatus | 'partial'

export type PoolSuggestionAccount = {
  account_id: string
  display_name: string
  email: string | null
  status: PoolSuggestionAccountStatus
}

export type PoolSuggestions = {
  data: PoolSuggestion[]
  metadata: {
    total: number
    partial: boolean
    truncated: boolean
    scanned_accounts: number
    total_accounts: number
    failed_accounts: number
    partial_accounts: number
    accounts: PoolSuggestionAccount[]
  }
}

export type PoolAutoResult = {
  empty?: PoolDisabled[]
  created: number
  partial: boolean
  skipped: number
}

export type PoolDisabled = {
  folder_id: string
  name: string
}

export type PoolDistributionAccount = {
  account_id: string | null
  name: string
  files: number
  bytes: number
  unknown_sizes: number
}

export type PoolDistribution = {
  files: number
  bytes: number
  unknown_sizes: number
  partial: boolean
  scope?: string
  folder_id?: string
  indexed_at?: string | null
  stale?: boolean
  accounts: PoolDistributionAccount[]
}

export type PoolCandidate = PoolCapacity & {
  account_id: string
  display_name: string
  email: string | null
  status: PoolMemberStatus
  owned_by_me: boolean
  eligible_owner: boolean
  eligible_member: boolean
  /** Another listed account of the same Google user; only one can join. */
  duplicate_of: string | null
}

export type PoolDiscovery = {
  folder_id: string
  folder_name: string
  accounts: PoolCandidate[]
}

export type PoolFileSort = 'name' | 'modified' | 'uploaded'

export type PoolFile = {
  empty_subtree?: boolean | null
  id: string
  name: string
  mime_type: string
  is_folder: boolean
  size_bytes: number | null
  modified_at: string | null
  /** When Cloudrive last finished uploading this file. Null for files added another way. */
  uploaded_at: string | null
  owner: (Person & { account_id: string | null }) | null
  account_ids: string[]
}

export type PoolFiles = {
  data: PoolFile[]
  metadata: {
    total: number
    offset: number
    limit: number
    partial: boolean
    breadcrumbs: { id: string; name: string }[]
    accounts: { account_id: string; status: PoolMemberStatus }[]
  }
}

export type PoolEvent = {
  id: number
  pool_id: string
  pool_name: string
  account_id: string | null
  account_name: string | null
  action: string
  reason: string | null
  file_name: string | null
  size_bytes: number | null
  created_at: string
}

export type PoolUpload = {
  id: string
  pool_id: string
  size: number
  state: 'uploading' | 'completed' | 'canceled' | 'failed'
  offset: number
  chunk_size: number
  /** Missing on servers that accept only `chunk_size`. */
  max_chunk_size?: number
  account_name: string
  account_email: string
  failovers: number
  file_id: string | null
  reason: string
}
