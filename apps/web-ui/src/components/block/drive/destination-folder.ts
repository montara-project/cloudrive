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

export function rememberDestination(wsId: string, account: string, prefix: string) {
  try {
    localStorage.setItem('drive:destination:' + wsId, JSON.stringify({ account, prefix }))
  } catch {
    // Preferences are optional when storage is blocked.
  }
}

export function suggestedDestination(
  wsId: string,
  targets: { id: string }[]
): { account: string; prefix: string } {
  try {
    const saved = JSON.parse(localStorage.getItem('drive:destination:' + wsId) ?? 'null')
    if (
      targets.some((t) => t.id === saved?.account) &&
      typeof saved.prefix === 'string' &&
      /^(?:[^/\\]+\/)*$/.test(saved.prefix) &&
      !saved.prefix.split('/').some((s: string) => s === '.' || s === '..')
    )
      return saved
  } catch {
    /* Storage may be disabled. */
  }
  return { account: '', prefix: '' }
}
