import type { PaginateDto } from '@cloudrive/shared/dtos'
import type {
  AxiosDeleteResponse,
  AxiosItemResponse,
  AxiosListResponse,
} from '@cloudrive/shared/types'
import type { AxiosResponse } from 'axios'

import type { CreateS3BucketDto } from '../../dtos/s3/schema'
import type { Models } from '../../models'

export type S3CredentialResources = {
  list: (wsId: string, params?: PaginateDto) => Promise<AxiosListResponse<Models.S3Credential>>
  create: (
    wsId: string,
    reqBody: { label?: string }
  ) => Promise<AxiosItemResponse<Models.S3Credential>>
  revoke: (wsId: string, credentialId: string) => Promise<AxiosDeleteResponse>
}

export type S3BucketResources = {
  config: () => Promise<AxiosItemResponse<{ endpoint?: string; region?: string }>>
  list: (wsId: string, params?: PaginateDto) => Promise<AxiosListResponse<Models.S3Bucket>>
  create: (wsId: string, reqBody: CreateS3BucketDto) => Promise<AxiosItemResponse<Models.S3Bucket>>
  delete: (wsId: string, bucketId: string) => Promise<AxiosDeleteResponse>
  recentFiles: (wsId: string, params?: PaginateDto) => Promise<AxiosListResponse<S3RecentFile>>
}

// S3RecentFile is a bucket object or one Google file. Its key opens through
// storage_account_id, which can differ from the account that uploaded it.
export type S3RecentFile = {
  type?: 'file' | 'folder'
  read_only?: boolean
  shortcut?: boolean
  starred?: boolean
  id?: string
  account_name?: string
  unlinked?: boolean
  key: string
  bucket: string
  size: number
  content_type?: string
  last_modified: string
  storage_account_id: string
  provider_slug?: string
  uploader_account_id?: string
  uploader_name?: string
  pools?: CategoryEntry['pools']
}

// DriveEntry is one folder or file at a prefix inside a provider account's
// drive, the shape the My Drive browser renders per row.
export type DriveEntry = {
  empty_subtree?: boolean | null
  source?: CategorySource
  parent_id?: string
  shortcut?: boolean
  shortcut_target_id?: string
  read_only?: boolean
  /** Google reported canDownload=false when the file was indexed. */
  no_download?: boolean
  owner?: string
  starred?: boolean
  id: string
  prefix?: string
  unlinked?: boolean
  name: string
  type: 'folder' | 'file'
  size: number
  content_type?: string
  last_modified: string
  account_id: string
  account_name: string
  provider_slug?: string
}

export type FailedAccount = {
  account_id: string
  account_name: string
  provider_slug: string
  reason: 'timeout' | 'denied' | 'quota' | 'unavailable'
}

export const entryKey = (e: DriveEntry, prefix = '') =>
  `${e.account_id}:${e.id || `${e.type}:${e.prefix ?? prefix}${e.name}`}`

type Scope = { account?: string; accounts?: string; providers?: string }

export type MetadataView = 'browse' | 'trash' | 'shared' | 'search' | 'starred' | 'starred-folders'
export type StarRequest = { account: string; id: string; key: string; starred: boolean }
export type FileCategory =
  | 'pdf'
  | 'document'
  | 'spreadsheet'
  | 'presentation'
  | 'archive'
  | 'image'
  | 'video'
  | 'audio'
  | 'code'
  | 'other'

export type CategorySource = 'my_drive' | 'shared_drive' | 'shared_with_me' | 'unlinked'
export type SourceProgress = {
  account_id: string
  source: CategorySource
  drive_id?: string
  drive_name?: string
  files: number
  indexed: boolean
  indexing: boolean
  failure?: string
  updated_at?: string
}

export type CategoryFilters = {
  pool_id?: string
  source?: CategorySource
  drive_id?: string
  category?: FileCategory | 'gallery' | 'documents'
  accounts?: string
  providers?: string
  q?: string
}
export type CategoryEntry = DriveEntry & {
  prefix: string
  pools?: { id: string; name: string }[]
  category: FileCategory
  /** Signed API path for an <img>. It is stable for a day so the browser can cache it. */
  thumbnail_url?: string
  drive_id?: string
  drive_name?: string
}
export type CategoryPage = {
  data: CategoryEntry[]
  metadata: {
    sources?: SourceProgress[]
    next_cursor?: string
    retryable?: boolean
    partial?: boolean
    failed_accounts?: FailedAccount[]
    indexing?: boolean
    indexing_accounts?: {
      account_id: string
      account_name: string
      provider_slug: string
      queued: boolean
      updated_at?: string
      files: number
      more: boolean
    }[]
    indexed_accounts?: number
    total_accounts?: number
  }
}
export type CategoryStatus = Required<
  Pick<
    CategoryPage['metadata'],
    'indexing' | 'indexing_accounts' | 'indexed_accounts' | 'total_accounts'
  >
> &
  Pick<CategoryPage['metadata'], 'failed_accounts' | 'partial' | 'sources'>

export type SyncAccount = {
  account_id: string
  account_name: string
  provider_slug: string
  status: 'indexed' | 'indexing' | 'queued' | 'paused' | 'failed' | 'warning'
  files: number
  updated_at?: string
  failure?: string
}

export type SyncMonitor = CategoryStatus & { can_manage: boolean; accounts: SyncAccount[] }

export type DriveResources = {
  syncMonitor: (wsId: string, signal: AbortSignal) => Promise<AxiosResponse<SyncMonitor>>
  categoryStream: (
    wsId: string,
    params: Omit<CategoryFilters, 'category' | 'q'> & { monitor?: 1 },
    signal: AbortSignal
  ) => Promise<AxiosResponse<ReadableStream<Uint8Array>>>
  categoryStatus: (
    wsId: string,
    params: Omit<CategoryFilters, 'category' | 'q'>,
    signal: AbortSignal
  ) => Promise<AxiosResponse<CategoryStatus>>
  categories: (
    wsId: string,
    params: CategoryFilters & { cursor?: string },
    signal: AbortSignal
  ) => Promise<AxiosResponse<CategoryPage>>
  star: (wsId: string, request: StarRequest) => Promise<void>
  metadata: (
    wsId: string,
    params: { account: string; view: MetadataView; term: string; token: string },
    signal: AbortSignal
  ) => Promise<AxiosListResponse<DriveEntry>>
  execute: (wsId: string, request: DriveAction) => Promise<void>
  list: (
    wsId: string,
    params?: Scope & { prefix?: string; offset?: number; limit?: number },
    signal?: AbortSignal
  ) => Promise<AxiosListResponse<DriveEntry>>
  search: (
    wsId: string,
    params: Scope & { term: string; cursor?: string },
    signal: AbortSignal
  ) => Promise<AxiosListResponse<DriveEntry>>
}

export type DriveAction = {
  id?: string
  account: string
  key: string
} & (
  | {
      action: 'upload'
      file: File
      /** One per file, the same on every retry. */
      uploadId?: string
      keepBoth?: boolean
      replace?: boolean
      onSaved?: (key: string) => void
      signal?: AbortSignal
      onProgress?: (loaded: number) => void
    }
  | { action: 'move' | 'rename'; destination: string }
  | { action: 'download'; filename: string; readPath?: string }
  | { action: 'restore'; id: string }
  | { action: 'folder'; signal?: AbortSignal }
  | { action: 'trash' | 'delete' }
)
