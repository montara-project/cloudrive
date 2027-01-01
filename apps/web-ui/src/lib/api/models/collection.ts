import type { DriveEntry } from '../services/types/s3'
import type { PoolFile } from './pools'

export type Collection = {
  id: string
  name: string
  item_count: number
  created_at: string
  updated_at: string
}

/** One file or folder. Name, type and size are from when it was added. */
export type CollectionItem = NewCollectionItem & {
  id: string
  account_name: string
  provider_slug: string
  created_at: string
}

export type NewCollectionItem = {
  account_id: string
  /** Google files are found by ID, files of other accounts by key. */
  file_id: string
  key: string
  name: string
  mime_type: string
  size_bytes: number | null
  is_folder: boolean
}

export function driveItem(entry: DriveEntry, prefix: string): NewCollectionItem {
  return {
    account_id: entry.account_id,
    file_id: entry.id,
    key: prefix + entry.name,
    name: entry.name,
    mime_type: entry.content_type ?? '',
    size_bytes: entry.type === 'folder' ? null : entry.size,
    is_folder: entry.type === 'folder',
  }
}

/** Opens through the owner if connected, otherwise through any account that sees the file. */
export function poolItem(file: PoolFile): NewCollectionItem | undefined {
  const owner = file.owner?.account_id
  const account = file.account_ids.find((id) => id === owner) ?? file.account_ids[0]
  if (!account) return undefined
  return {
    account_id: account,
    file_id: file.id,
    key: '',
    name: file.name,
    mime_type: file.mime_type,
    size_bytes: file.size_bytes,
    is_folder: file.is_folder,
  }
}
