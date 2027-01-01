import type {
  CleanupItem,
  CleanupKeep,
  CleanupResult,
  CleanupSummary,
  CleanupTarget,
  DuplicateGroup,
} from '@/lib/api/dtos/manager-cleanup'
import type { TransferPrefill } from '@/lib/api/dtos/transfer-center'

export const categories = {
  large: { label: 'Large files', help: 'Your biggest files, largest first.' },
  old: { label: 'Old files', help: 'Files nobody has changed for a long time.' },
  duplicate: {
    label: 'Duplicates',
    help: 'Files with identical content in any of your accounts, even when the names differ. Choose the copy to keep.',
  },
  orphaned: {
    label: 'Lost files',
    help: 'Files you own that are in no folder you can open. They still use space.',
  },
  shortcut: { label: 'Broken shortcuts', help: 'Shortcuts to files that are gone or in Trash.' },
  empty: {
    label: 'Empty folders',
    help: 'Select empty folders or pools to hide them from Cloudrive or move them to Google Drive Trash.',
  },
  trash: { label: 'Trash', help: 'Trashed files use space until they are permanently deleted.' },
  folders: { label: 'Folder sizes', help: 'See which folders use the most space.' },
} as const
export type Category = keyof typeof categories

export const reasons: Record<string, string> = {
  no_trash_support: 'This provider has no Trash, so review only.',
  inside_trashed_folder: 'Inside a trashed folder. Restore the folder first.',
  target_missing: 'The original is gone or you can no longer open it.',
  target_trashed: 'The original is in Trash.',
  in_pool: 'Used by a virtual drive.',
}

export const emptyLabel = (n: number) =>
  n ? `${n} empty subfolder${n === 1 ? '' : 's'} · 0 files` : 'Empty'

export const itemKey = (item: { account_id: string; file_id: string; key?: string | null }) =>
  `${item.account_id}/${item.file_id || item.key}`

export function counter(summary: CleanupSummary, category: Category) {
  if (category === 'folders') return undefined
  if (category === 'duplicate') return summary.duplicates
  const field = category === 'shortcut' ? 'shortcuts' : category
  return summary.accounts.reduce(
    (sum, account) => ({
      count: sum.count + account[field].count,
      bytes: sum.bytes + (account[field].bytes ?? 0),
    }),
    { count: 0, bytes: 0 }
  )
}

/** Transfers takes one source account, known paths and at most 200 items. */
export function transferPrefill(items: CleanupItem[]): TransferPrefill | string {
  if (items.length > 200) return 'Select at most 200 files to move.'
  if (new Set(items.map((item) => item.account_id)).size > 1)
    return 'Select files from one account to move them.'
  if (items.some((item) => item.key === null))
    return 'Some selected files have no known folder, so they cannot be moved here.'
  return {
    account_id: items[0].account_id,
    operation: 'move',
    items: items.map((item) => ({
      id: item.file_id,
      key: item.key!,
      name: item.name,
      folder: item.kind === 'folder',
      size: item.size,
    })),
  }
}

export type Choice = { keep: CleanupKeep; remove: string[] }

export const isKept = (item: CleanupItem, keep: CleanupKeep) =>
  item.account_id === keep.account_id && item.file_id === keep.file_id

export const keepReasons: Record<DuplicateGroup['keep_reason'], string> = {
  shared: 'Suggested: it is shared, so links keep working',
  no_quota: 'Suggested: this storage has no quota to fill',
  free_space: 'Suggested: this account has the most free space',
  oldest: 'Suggested: the oldest copy',
}

/** Bytes the other copies free when this one stays. A copy without Trash frees nothing. */
export function reclaimable(group: DuplicateGroup, keep: CleanupKeep) {
  const cost = (kept: CleanupKeep) => {
    const item = group.items.find((item) => isKept(item, kept))
    return item?.actions.includes('trash') ? (item.size ?? 0) : 0
  }
  return group.reclaimable_bytes + cost(group.suggested_keep) - cost(keep)
}

/** Only copies other than the kept one, each paired with it for the live check. */
export function duplicateTargets(groups: DuplicateGroup[], choices: Map<string, Choice>) {
  return groups.flatMap((group) => {
    const choice = choices.get(group.md5 + group.size)
    if (!choice) return []
    return group.items
      .filter(
        (item) =>
          !isKept(item, choice.keep) &&
          item.actions.includes('trash') &&
          choice.remove.includes(itemKey(item))
      )
      .map((item) => ({ item, keep: choice.keep }))
  })
}

/**
 * Sends confirmed items 25 at a time. A lost response stops the run: that batch
 * is unknown and the rest was never sent, so neither is reported as done.
 */
export async function runBatches(
  targets: CleanupTarget[],
  send: (batch: CleanupTarget[]) => Promise<CleanupResult[]>,
  message: (error: unknown) => string,
  progress: (done: number) => void = () => undefined
) {
  const results: CleanupResult[] = []
  const processed = new Set<string>()
  const pending = (item: CleanupTarget) => !processed.has(itemKey(item))
  const fail = (items: CleanupTarget[], code: string, error: string) =>
    results.push(
      ...items.map(({ account_id, file_id }) => ({ account_id, file_id, ok: false, code, error }))
    )
  for (let i = 0; i < targets.length; i += 25) {
    const batch = targets.slice(i, i + 25).filter(pending)
    if (!batch.length) continue
    try {
      const reply = new Map((await send(batch)).map((result) => [itemKey(result), result]))
      // A tree response also covers selected descendants on later pages.
      for (const [key, result] of reply) {
        processed.add(key)
        results.push(result)
      }
      fail(batch.filter(pending), 'unverified', 'No result returned. Reload before trying again.')
    } catch (error) {
      fail(batch, 'unverified', `${message(error)} Reload before trying again.`)
      fail(targets.slice(i + 25).filter(pending), 'not_sent', 'Not attempted.')
      break
    }
    progress(Math.min(i + 25, targets.length))
  }
  return results
}
