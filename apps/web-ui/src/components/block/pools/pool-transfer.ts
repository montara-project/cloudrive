import { isAxiosError } from 'axios'

import type { PoolUpload } from '@/lib/api/models/pools'
import type { PoolUploadApi } from '@/lib/api/services/pools'

import { RateGate, sleep } from './pool-rate'

const LIMIT = 6
// A rate limit says nothing about the file, so it gets more tries (about 15 minutes).
const RATE_LIMIT = 20
const MAX_HOLD_S = 300
const transient = new Set([408, 429, 500, 502, 503, 504])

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

const SAMPLE = 64 * 1024

/** Tells files with the same name, size and time apart without reading them whole. */
export async function fingerprint(file: File) {
  const starts = [0, Math.floor((file.size - SAMPLE) / 2), file.size - SAMPLE]
  const samples = starts.map((at) => file.slice(Math.max(0, at), Math.max(0, at) + SAMPLE))
  const hash = await crypto.subtle.digest('SHA-256', await new Blob(samples).arrayBuffer())
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('')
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
  /** `sent` is how many new bytes this answer confirmed. */
  onUpdate: (upload: PoolUpload, sent: number) => void
  wait?: typeof sleep
  /** Shared by a queue, so that one 429 pauses all of its files. */
  gate?: RateGate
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
      else
        next = await api.chunk(
          upload.id,
          upload.offset,
          file.slice(upload.offset, upload.offset + upload.chunk_size),
          signal
        )
      const moved = !upload || next.offset > upload.offset || next.failovers > upload.failovers
      const sent = upload && !canceling && !checking ? Math.max(0, next.offset - upload.offset) : 0
      upload = next
      onUpdate(upload, sent)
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
      if (failure.upload) {
        upload = failure.upload
        onUpdate(upload, 0)
        if (upload.state !== 'uploading') return upload
      }
      ask = !!upload
      if (failure.status === 429) {
        if (++limited > RATE_LIMIT) throw error
        // Jitter keeps other tabs and devices from returning in the same moment.
        gate.hold(backoff(limited, failure.retryAfter, MAX_HOLD_S) + Math.random() * 1000)
        continue
      }
      unsure ||= !upload && canRetry(failure)
      if (!canRetry(failure) || ++failures > LIMIT) throw error
      await pause(failure.retryAfter)
    }
  }
}
