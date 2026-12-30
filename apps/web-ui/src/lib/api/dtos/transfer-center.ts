// Mirrors contract-transfer.md, section 1. A job is its own preview: creating
// one only scans, and nothing is written until it is approved.
export type TransferOperation = 'copy' | 'move'
export type TransferState =
  | 'scanning'
  | 'review'
  | 'queued'
  | 'running'
  | 'paused'
  | 'completed'
  | 'completed_with_errors'
  | 'failed'
  | 'canceled'
export type TransferAction =
  | 'approve'
  | 'resolve'
  | 'pause'
  | 'resume'
  | 'cancel'
  | 'retry'
  | 'undo'
export type FileConflict = 'ask' | 'skip' | 'rename'
export type FolderConflict = FileConflict | 'merge'
export type ConflictAction = 'skip' | 'rename' | 'merge'

/** In the UI `account_id` can also hold a pool, see pool-ref.ts. The service sends the right field. */
export type TransferRef = { account_id: string; id: string; key: string }

export type TransferNode = {
  id: string
  key: string
  name: string
  folder: boolean
  size: number | null
  modified_at: string | null
  /** Other people, or anyone with a link, can open it. */
  shared: boolean
  unsupported: string
  move_blocked: string
}

export type TransferFolder = { folder: TransferNode; items: TransferNode[]; next: string }

export type CompareStatus = 'same' | 'different' | 'unknown' | 'left_only' | 'right_only'
export type CompareEntry = {
  name: string
  folder: boolean
  status: CompareStatus
  left: TransferNode | null
  right: TransferNode | null
}
export type TransferComparison = { entries: CompareEntry[]; truncated: boolean }

export type CreateTransfer = {
  idempotency_key: string
  operation: TransferOperation
  source_account_id: string
  items: { id: string; key: string; folder: boolean }[]
  destination: TransferRef
  file_conflict: FileConflict
  folder_conflict: FolderConflict
  bandwidth_bps: number | null
}

/** Puts moved originals back. The copies at the destination always stay. */
export type TransferUndo = {
  /** The restore's own job. Only canceling it uses this ID. */
  job_id: string
  status: 'queued' | 'running' | 'completed' | 'completed_with_errors' | 'failed' | 'canceled'
  total: number
  done: number
  failed: number
  reason: string
  message: string
  finished_at: string | null
}

type TransferParty = { account_id: string; name: string; provider: string }
export type TransferJob = {
  item_name?: string
  id: string
  operation: TransferOperation
  origin: 'manual' | 'balance'
  status: TransferState
  reason: string
  message: string
  source: TransferParty
  /** One ID is set, or none once that account or pool is gone. `provider` still tells the kind. */
  destination: Omit<TransferParty, 'account_id'> & {
    account_id: string | null
    virtual_pool_id?: string | null
    shared_pool_id?: string | null
    id: string
    key: string
  }
  file_conflict: FileConflict
  folder_conflict: FolderConflict
  bandwidth_bps: number | null
  plan: string
  /** The owner chose to move shared files too. Changing it starts a new check. */
  force_move?: boolean
  /** Shared files the source account owns, which only a forced move can take. */
  force_eligible?: number
  files_total: number
  files_done: number
  folders_total: number
  bytes_total: number
  bytes_done: number
  bytes_per_second: number
  conflicts: number
  open_conflicts: number
  unsupported: number
  skipped: number
  failed: number
  destination_free_bytes: number | null
  current: string
  attempts: number
  retry_at: string | null
  actions: TransferAction[]
  undo?: TransferUndo | null
  /** Moved items whose original can, or cannot, be restored. */
  undo_available?: number
  undo_blocked?: number
  created_at: string
  started_at: string | null
  finished_at: string | null
}
export type TransferJobs = { jobs: TransferJob[]; next: string }

export type TransferItemFilter =
  | 'all'
  | 'conflicts'
  | 'unsupported'
  | 'failed'
  | 'skipped'
  | 'done'
  | 'undo_available'
  | 'restored'
  | 'undo_failed'
export type TransferItem = {
  id: number
  path: string
  name: string
  folder: boolean
  size: number | null
  status: 'pending' | 'running' | 'verified' | 'done' | 'skipped' | 'failed'
  conflict: '' | 'file' | 'folder' | 'type' | 'duplicate'
  /** 'ask' is an open conflict; 'copy' has none. */
  action: 'copy' | 'ask' | ConflictAction
  reason: string
  message: string
  bytes_done: number
  target_name: string
  undo?: '' | 'available' | 'pending' | 'restored' | 'blocked' | 'failed'
  undo_reason?: string
  undo_message?: string
}
export type TransferItems = { items: TransferItem[]; next: string }

export type Resolution = { id: number; action: ConflictAction }

/** Files another Storage Manager screen hands over. It fills the form and never submits. */
export type TransferPrefill = {
  account_id: string
  /** `key` is the full path without outer slashes; `id` is the Google file ID or ''. */
  items: { id: string; key: string; name: string; folder: boolean; size: number | null }[]
  operation?: TransferOperation
}
