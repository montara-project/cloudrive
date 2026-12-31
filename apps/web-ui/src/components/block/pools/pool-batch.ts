import { axiosErrorMessage } from '@cloudrive/shared/lib'
import { useState } from 'react'

import type { PoolFile } from '@/lib/api/models/pools'

export type BatchResult = { file: PoolFile; error?: string }

const PARALLEL = 3

/** Runs every item, also after a failure, because each may use another account. */
export async function runBatch(
  files: PoolFile[],
  run: (file: PoolFile) => Promise<unknown>,
  onResult: (result: BatchResult) => void
) {
  const queue = [...files]
  await Promise.all(
    Array.from({ length: PARALLEL }, async () => {
      for (let file = queue.shift(); file; file = queue.shift()) {
        try {
          await run(file)
          onResult({ file })
        } catch (error) {
          onResult({ file, error: axiosErrorMessage(error) })
        }
      }
    })
  )
}

/** Applies a click on `id`. With an anchor, the whole range takes its new state. */
export function toggleRange(ids: string[], selected: Set<string>, id: string, anchor?: string) {
  const [from, to] = [ids.indexOf(anchor ?? id), ids.indexOf(id)]
  const range = from < 0 ? [id] : ids.slice(Math.min(from, to), Math.max(from, to) + 1)
  const next = new Set(selected)
  for (const item of range) {
    if (selected.has(id)) next.delete(item)
    else next.add(item)
  }
  return next
}

/** Selection inside one folder. Items that leave the list leave the selection. */
export function usePoolSelection(files: PoolFile[], folderId: string) {
  const [state, setState] = useState({ folderId, ids: new Set<string>(), anchor: '' })
  const current = state.folderId === folderId ? state : { ids: new Set<string>(), anchor: '' }
  const selected = files.filter((file) => current.ids.has(file.id))
  const ids = new Set(selected.map((file) => file.id))
  return {
    selected,
    has: (id: string) => ids.has(id),
    all: files.length > 0 && selected.length === files.length,
    toggle: (id: string, range: boolean) =>
      setState({
        folderId,
        anchor: id,
        ids: toggleRange(
          files.map((file) => file.id),
          ids,
          id,
          range ? current.anchor || undefined : undefined
        ),
      }),
    set: (on: boolean) =>
      setState({ folderId, anchor: '', ids: new Set(on ? files.map((file) => file.id) : []) }),
  }
}
