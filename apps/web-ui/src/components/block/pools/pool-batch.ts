import { axiosErrorMessage } from '@cloudrive/shared/lib'
import { useState } from 'react'

import type { PoolFile } from '@/lib/api/models/pools'

import { RateGate, sleep } from './pool-rate'
import { uploadError } from './pool-transfer'

export type BatchResult<T = PoolFile> = { file: T; error?: string }

const PARALLEL = 3
const TRIES = 5
const MAX_HOLD_S = 300

/**
 * Runs every item, also after a failure, because each may use another account.
 * A 429 pauses all of them, and only the refused item is sent again.
 */
export async function runBatch<T extends object>(
  files: T[],
  run: (file: T) => Promise<unknown>,
  onResult: (result: BatchResult<T>) => void,
  wait = sleep
) {
  const queue = [...files]
  const gate = new RateGate(wait)
  const send = async (file: T) => {
    for (let tries = 1; ; tries++) {
      await gate.ready()
      try {
        return await run(file)
      } catch (error) {
        const { status, retryAfter } = uploadError(error)
        if (status !== 429 || tries === TRIES) throw error
        gate.hold(Math.min(MAX_HOLD_S, Math.max(retryAfter, 2 ** tries)) * 1000)
      }
    }
  }
  await Promise.all(
    Array.from({ length: PARALLEL }, async () => {
      for (let file = queue.shift(); file; file = queue.shift()) {
        try {
          await send(file)
          onResult({ file })
        } catch (error) {
          onResult({ file, error: axiosErrorMessage(error) })
        }
      }
    })
  )
}

/** Applies a click on `id`. With an anchor, the whole range takes its new state. */
export function toggleRange(
  ids: string[],
  selected: Set<string>,
  id: string,
  anchor?: string,
  extend = false
) {
  const [from, to] = [ids.indexOf(anchor ?? id), ids.indexOf(id)]
  const range = from < 0 ? [id] : ids.slice(Math.min(from, to), Math.max(from, to) + 1)
  const next = new Set(selected)
  for (const item of range) {
    if (!extend && selected.has(id)) next.delete(item)
    else next.add(item)
  }
  return next
}

/** Selection inside one folder. Items that leave the list leave the selection. */
export function usePoolSelection<T extends { id: string }>(
  files: T[],
  folderId: string,
  key: (file: T) => string = (file) => file.id
) {
  const [state, setState] = useState({ folderId, ids: new Set<string>(), anchor: '' })
  const current = state.folderId === folderId ? state : { ids: new Set<string>(), anchor: '' }
  const selected = files.filter((file) => current.ids.has(key(file)))
  const ids = new Set(selected.map(key))
  return {
    selected,
    has: (id: string) => ids.has(id),
    all: files.length > 0 && selected.length === files.length,
    toggle: (id: string, range: boolean, extend = false) =>
      setState({
        folderId,
        anchor: id,
        ids: toggleRange(
          files.map(key),
          ids,
          id,
          range ? current.anchor || undefined : undefined,
          extend
        ),
      }),
    set: (on: boolean) =>
      setState({ folderId, anchor: '', ids: new Set(on ? files.map(key) : []) }),
  }
}
