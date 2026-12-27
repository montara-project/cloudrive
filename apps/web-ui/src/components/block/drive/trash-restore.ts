import type { DriveAction, DriveEntry } from '@/lib/api/services/types/s3'

export function trashRestore(
  item: DriveEntry,
  account: string,
  writable: boolean
): DriveAction | undefined {
  if (!writable || item.account_id !== account || !item.id?.trim() || item.unlinked) return
  // In Trash the ID belongs to the shortcut itself. Never follow its read path.
  if (item.read_only && !(item.shortcut && item.provider_slug === 'google_drive')) return
  return { account, action: 'restore', id: item.id, key: item.name }
}
