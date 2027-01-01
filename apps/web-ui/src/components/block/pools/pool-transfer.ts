import { isAxiosError } from 'axios'

import type { PoolUpload } from '@/lib/api/models/pools'
import type { PoolUploadApi } from '@/lib/api/services/pools'

import { ChunkSizer } from './pool-chunk'
import { RateGate, sleep } from './pool-rate'

const LIMIT = 6
// A rate limit says nothing about the file, so it gets more tries (about 15 minutes).
const RATE_LIMIT = 20
const MAX_HOLD_S = 300
// 520 to 524 are Cloudflare failing to reach or wait for the server.
const transient = new Set([408, 429, 500, 502, 503, 504, 520, 521, 522, 523, 524])

export type Failure = { status?: number; code?: string; upload?: PoolUpload; retryAfter: number }

export function uploadError(error: unknown): Failure {
  const response = isAxiosError(error) ? error.response : undefined
  const body = response?.data as { code?: string; data?: PoolUpload } | undefined
  return {
    status: response?.status,
    code: body?.code,
    upload: body?.data?.state ? body.data : undefined,
    retryAfter: Number(response?.headers?.['retry-after']) || 0,
  }
}

const SLICE = 4 * 1024 * 1024
// A chosen file never changes, so matching and resuming read it only once.
const known = new WeakMap<File, string>()

/**
 * SHA-256 over the SHA-256 of every slice, because browsers cannot hash a stream.
 * It covers every byte with one slice in memory, and throws once `stopped`.
 */
export async function fingerprint(file: File, stopped = () => false) {
  const done = known.get(file)
  if (done) return done
  const parts: ArrayBuffer[] = []
  for (let at = 0; at < file.size; at += SLICE) {
    if (stopped()) throw new Error('stopped')
    const slice = await file.slice(at, at + SLICE).arrayBuffer()
    parts.push(await crypto.subtle.digest('SHA-256', slice))
  }
  const hash = await crypto.subtle.digest('SHA-256', await new Blob(parts).arrayBuffer())
  const print = new Uint8Array(hash).reduce((hex, b) => hex + b.toString(16).padStart(2, '0'), '')
  known.set(file, print)
  return print
}

const canRetry = ({ status, code }: Failure) =>
  !status || transient.has(status) || code === 'busy' || code === 'offset_mismatch'

const aborted = (signal: AbortSignal) =>
  new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve(), { once: true }))

type Transfer = {
  file: File
  key: string
  /** An open session to continue or cancel. */
  upload?: PoolUpload
  folder?: string
  signal: AbortSignal
  /** `sent` is how many new bytes this answer confirmed, and `ms` how long they took. */
  onUpdate: (upload: PoolUpload, sent: number, ms: number) => void
  wait?: typeof sleep
  /** Shared by a queue, so that one 429 pauses all of its files. */
  gate?: RateGate
  /** Shared by a queue, so that every file starts with a size that works. */
  sizer?: ChunkSizer
}

/**
 * Sends one file and returns its final server state. The server owns the offset:
 * it can fall back to 0 when the upload moves to another account. After any
 * unclear answer the server is asked before more bytes are sent, and aborting
 * `signal` cancels through the server because Google may already have the file.
 * Without any session to cancel, aborting throws.
 */
export async function transfer(
  api: PoolUploadApi,
  {
    file,
    key,
    folder,
    signal,
    onUpdate,
    wait = sleep,
    gate = new RateGate(wait),
    sizer = new ChunkSizer(),
    ...open
  }: Transfer
): Promise<PoolUpload> {
  let upload = open.upload
  let ask = !!upload
  let failures = 0
  let limited = 0
  // A lost answer to create may have left a session behind.
  let unsure = false
  const backoff = (tries: number, retryAfter: number, max: number) =>
    Math.min(max, Math.max(retryAfter, Math.min(30, 2 ** (tries - 1)))) * 1000
  const pause = (retryAfter = 0) =>
    wait(backoff(failures, retryAfter, 60), signal.aborted ? undefined : signal)
  for (;;) {
    const canceling = signal.aborted
    if (canceling && !upload && !unsure) throw signal.reason
    if (gate.held) {
      await (canceling ? gate.held : Promise.race([gate.held, aborted(signal)]))
      continue
    }
    const checking = ask
    const sending = !!upload && !canceling && !checking
    const started = Date.now()
    let size = 0
    try {
      let next: PoolUpload
      if (!upload)
        next = await api.create({
          idempotency_key: key,
          name: file.name,
          size: file.size,
          mime_type: file.type || 'application/octet-stream',
          folder_id: folder,
        })
      else if (canceling) next = await api.cancel(upload.id)
      else if (ask) next = await api.status(upload.id)
      else {
        size = Math.min(sizer.next(file.size), upload.max_chunk_size ?? upload.chunk_size)
        const body = file.slice(upload.offset, upload.offset + size)
        next = await api.chunk(upload.id, upload.offset, body, signal)
      }
      const moved = !upload || next.offset > upload.offset || next.failovers > upload.failovers
      const sent = upload && sending ? Math.max(0, next.offset - upload.offset) : 0
      const ms = Date.now() - started
      if (sending) sizer.done(size, sent, ms)
      upload = next
      onUpdate(upload, sent, ms)
      if (upload.state !== 'uploading') return upload
      ask = false
      if (moved) failures = limited = 0
      else if (!checking) {
        if (++failures > LIMIT) throw new Error('stalled')
        await pause()
      }
    } catch (error) {
      if (upload && !canceling && signal.aborted) continue
      const failure = uploadError(error)
      const { status } = failure
      if (sending && (!status || status === 408 || status >= 500)) sizer.failed(size)
      const smaller = sending && status === 413 && sizer.refused(size)
      if (failure.upload) {
        upload = failure.upload
        onUpdate(upload, 0, 0)
        if (upload.state !== 'uploading') return upload
      }
      ask = !!upload
      if (status === 429) {
        if (++limited > RATE_LIMIT) throw error
        // Jitter keeps other tabs and devices from returning in the same moment.
        gate.hold(backoff(limited, failure.retryAfter, MAX_HOLD_S) + Math.random() * 1000)
        continue
      }
      unsure ||= !upload && canRetry(failure)
      if (!(smaller || canRetry(failure)) || ++failures > LIMIT) throw error
      await pause(failure.retryAfter)
    }
  }
}
