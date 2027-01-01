import { axiosErrorMessage, formatBytes } from '@cloudrive/shared/lib'
import { useEffect, useRef, useState } from 'react'

import type { PoolUpload } from '@/lib/api/models/pools'
import type { DropInfo } from '@/lib/api/models/upload-link'
import type { PoolUploadApi } from '@/lib/api/services/pools'

import { ChunkSizer } from '../pools/pool-chunk'
import { canRetryJob } from '../pools/pool-queue'
import { transfer } from '../pools/pool-transfer'

export type DropItem = {
  id: string
  file: File
  state: 'waiting' | 'uploading' | 'completed' | 'failed' | 'canceled'
  progress: number
  error?: string
  reason?: string
  /** The server closed this upload, so another try needs a new key. */
  ended?: boolean
}

const failures: Record<string, string> = {
  no_capacity: 'There is not enough space for this file.',
  unconfirmed: 'Could not confirm this file. Ask the recipient whether it arrived.',
  verification_failed: 'The stored file did not match. Ask the recipient to check it.',
}

/** How a finished upload looks in the list. */
export const dropOutcome = ({ state, reason }: PoolUpload): Partial<DropItem> => {
  if (state === 'uploading') return {}
  if (state !== 'failed') return { state }
  return { state, reason, ended: true, error: failures[reason] ?? 'Could not upload this file.' }
}

/** Not when the file may have arrived: sending it again could store a copy. */
export const canRetryDrop = (item: DropItem) => item.state === 'failed' && canRetryJob(item)

/** Uploads one file at a time, so a visitor stays within the request limit. */
export function useDropQueue(api: PoolUploadApi, info?: DropInfo) {
  const [items, setItems] = useState<DropItem[]>([])
  const running = useRef(Promise.resolve())
  const [sizer] = useState(() => new ChunkSizer())
  const aborts = useRef(new Map<string, AbortController>())
  const active = items.some((item) => item.state === 'waiting' || item.state === 'uploading')

  useEffect(() => {
    if (!active) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [active])

  const patch = (id: string, change: Partial<DropItem>) =>
    setItems((old) => old.map((item) => (item.id === id ? { ...item, ...change } : item)))

  const run = async ({ id, file }: DropItem, signal: AbortSignal) => {
    if (signal.aborted) return
    patch(id, { state: 'uploading' })
    try {
      const done = await transfer(api, {
        file,
        key: id,
        signal,
        sizer,
        onUpdate: (upload) =>
          patch(id, { progress: file.size ? (upload.offset / file.size) * 100 : 0 }),
      })
      patch(id, dropOutcome(done))
    } catch (error) {
      if (signal.aborted) patch(id, { state: 'canceled' })
      else patch(id, { state: 'failed', error: axiosErrorMessage(error) })
    }
  }

  const enqueue = (item: DropItem) => {
    const abort = new AbortController()
    aborts.current.set(item.id, abort)
    running.current = running.current.then(() => run(item, abort.signal))
  }

  const add = (files: File[]) => {
    const added = files.map((file): DropItem => {
      const large = !!info && file.size > info.max_file_size
      return {
        id: crypto.randomUUID(),
        file,
        progress: 0,
        state: large ? 'failed' : 'waiting',
        error: large ? `Larger than ${formatBytes(info.max_file_size)}.` : undefined,
      }
    })
    setItems((old) => [...old, ...added])
    for (const item of added) if (item.state === 'waiting') enqueue(item)
  }

  return {
    items,
    active,
    add,
    cancel: (item: DropItem) => {
      aborts.current.get(item.id)?.abort()
      if (item.state === 'waiting') patch(item.id, { state: 'canceled' })
    },
    // After a lost answer the same key continues the upload without a copy.
    retry: (item: DropItem) => {
      if (!canRetryDrop(item)) return
      const next: DropItem = {
        id: item.ended ? crypto.randomUUID() : item.id,
        file: item.file,
        state: 'waiting',
        progress: 0,
      }
      setItems((old) => old.map((other) => (other.id === item.id ? next : other)))
      enqueue(next)
    },
  }
}
