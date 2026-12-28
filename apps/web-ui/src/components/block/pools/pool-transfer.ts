import { isAxiosError } from 'axios'

import type { PoolUpload } from '@/lib/api/models/pools'
import type { PoolUploadApi } from '@/lib/api/services/pools'

const LIMIT = 6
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

const canRetry = ({ status, code }: Failure) =>
  !status || transient.has(status) || code === 'busy' || code === 'offset_mismatch'

function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', done)
      resolve()
    }
    const timer = setTimeout(done, ms)
    signal?.addEventListener('abort', done)
  })
}

type Transfer = {
  file: File
  key: string
  /** An open session to continue or cancel. */
  upload?: PoolUpload
  folder?: string
  signal: AbortSignal
  onUpdate: (upload: PoolUpload) => void
  wait?: typeof sleep
}

/**
 * Sends one file and returns its final server state. The server owns the offset:
 * it can fall back to 0 when the upload moves to another account. After any
 * unclear answer the server is asked before more bytes are sent, and aborting
 * `signal` cancels through the server because Google may already have the file.
 */
export async function transfer(
  api: PoolUploadApi,
  { file, key, folder, signal, onUpdate, wait = sleep, ...open }: Transfer
): Promise<PoolUpload> {
  let upload = open.upload
  let ask = !!upload
  let failures = 0
  const pause = (retryAfter = 0) =>
    wait(
      Math.min(60, Math.max(retryAfter, Math.min(30, 2 ** (failures - 1)))) * 1000,
      signal.aborted ? undefined : signal
    )
  for (;;) {
    const canceling = signal.aborted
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
      upload = next
      onUpdate(upload)
      if (upload.state !== 'uploading') return upload
      // Every byte is sent but the result is open: poll, never send again.
      ask = upload.size > 0 && upload.offset >= upload.size
      if (moved) failures = 0
      if (ask || (!moved && !checking)) {
        if (++failures > LIMIT) throw new Error('stalled')
        await pause()
      }
    } catch (error) {
      if (upload && !canceling && signal.aborted) continue
      const failure = uploadError(error)
      if (failure.upload) {
        upload = failure.upload
        onUpdate(upload)
        if (upload.state !== 'uploading') return upload
      }
      ask = !!upload
      if (!canRetry(failure) || ++failures > LIMIT) throw error
      await pause(failure.retryAfter)
    }
  }
}
