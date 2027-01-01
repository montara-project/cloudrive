export type CleanupListCategory = 'large' | 'old' | 'orphaned' | 'shortcut' | 'empty' | 'trash'
export type CleanupAction = 'hide' | 'trash' | 'restore' | 'delete'
export type CleanupScan = {
  account_id: string
  account_name: string
  provider_slug: string
  state: 'never' | 'scanning' | 'complete' | 'failed'
  files: number
  failure: '' | 'quota' | 'denied' | 'timeout' | 'unavailable'
  partial: boolean
  started_at: string | null
  finished_at: string | null
}
export type CleanupCounter = { count: number; bytes: number | null }
export type CleanupSummary = {
  accounts: (CleanupScan &
    Record<'large' | 'old' | 'orphaned' | 'trash' | 'shortcuts' | 'empty', CleanupCounter>)[]
  duplicates: CleanupCounter & { groups: number }
}
export type FolderContents = {
  files: number
  folders: number
  bytes: number
  unknown_sizes: number
  version: string
  name: string
  can_trash: boolean
}
export type CleanupItem = {
  empty_descendant_count?: number
  pool_id?: string
  pool_name?: string
  account_id: string
  account_name: string
  provider_slug: string
  file_id: string
  name: string
  kind: 'file' | 'folder'
  mime_type: string
  size: number | null
  key: string | null
  modified_at: string | null
  created_at: string | null
  owned_by_me: boolean | null
  shared: boolean | null
  trashed: boolean
  in_pool: boolean
  public_link: boolean
  version: string
  actions: CleanupAction[]
  reason: string
}
export type CleanupKeep = { account_id: string; file_id: string }
export type DuplicateGroup = {
  md5: string
  size: number
  count: number
  accounts: number
  reclaimable_bytes: number
  suggested_keep: CleanupKeep
  keep_reason: 'shared' | 'no_quota' | 'free_space' | 'oldest'
  items: CleanupItem[]
}
export type FolderUsage = {
  file_id: string
  key: string | null
  name: string
  files: number
  folders: number
  size: number | null
}
export type CleanupFilters = { account_id: string; min_bytes: number; older_than_days: number }
export type CleanupPage<T> = {
  data: T[]
  metadata: { next_cursor: string; partial: boolean; direct?: { files: number; size: number } }
}
export type CleanupTarget = {
  empty_descendant_count?: number
  pool_id?: string
  account_id: string
  file_id: string
  version: string
  keep?: CleanupKeep
}
export type CleanupResult = {
  name?: string
  account_id: string
  file_id: string
  ok: boolean
  code: string
  error: string
  item?: CleanupItem
}
