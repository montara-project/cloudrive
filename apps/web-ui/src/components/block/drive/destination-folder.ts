import type { DriveEntry } from '@/lib/api/services/types/s3'

export function isDestinationFolder(entry: DriveEntry, account: string) {
  return (
    entry.account_id === account &&
    entry.type === 'folder' &&
    !entry.read_only &&
    !entry.unlinked &&
    !entry.shortcut &&
    !!entry.name.trim() &&
    !/[\\/]/.test(entry.name) &&
    entry.name !== '.' &&
    entry.name !== '..'
  )
}
