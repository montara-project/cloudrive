import type { DriveEntry } from '@/lib/api/services/types/s3'

import { externalSource } from '@/lib/category-sources'

export function triagePermissions(file: DriveEntry & { canWrite?: boolean }, kind?: string) {
  const collect = !!kind && file.type === 'file' && !file.unlinked && !file.shortcut
  const writable = collect && file.canWrite !== false && !file.read_only && !externalSource(file)
  const trash = writable && kind === 'google' && !!file.id?.trim()
  return { collect, trash, move: trash || (writable && kind === 'local') }
}

export function editing(target: HTMLElement) {
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
}

export function afterTrash(index: number, length: number) {
  return Math.min(index, length - 2)
}
