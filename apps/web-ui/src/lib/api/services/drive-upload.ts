import { isAxiosError, type AxiosInstance } from 'axios'

import { ChunkSizer, MAX_CHUNK } from '@/components/block/pools/pool-chunk'
import { sleep } from '@/components/block/pools/pool-rate'

import type { DriveAction } from './types/s3'

type Request = Extract<DriveAction, { action: 'upload' }>
type Session = {
  id: string
  state: 'active' | 'done' | 'aborted'
  offset: number
  min_chunk: number
}

function retryable(error: unknown) {
  if (!isAxiosError(error)) return false
  const status = error.response?.status
  return (
    !status ||
    status === 408 ||
    status === 429 ||
    status >= 500 ||
    (status === 409 && typeof error.response?.data?.offset === 'number')
  )
}

async function abortUpload(api: AxiosInstance, url: string) {
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      await api.delete(url)
      return
    } catch (error) {
      if (!retryable(error)) return
      await sleep(500 * 2 ** attempt)
    }
  }
}

// False asks the caller to use the legacy route for an unsupported connector.
export async function driveUpload(api: AxiosInstance, base: string, request: Request) {
  const { file, signal, onProgress, key, uploadId } = request
  const chunks = new ChunkSizer()
  let url = ''
  let failures = 0
  let probe = false
  let session: Session | undefined
  try {
    while (true) {
      signal?.throwIfAborted()
      try {
        if (!url) {
          const { data } = await api.post<Session>(
            base,
            {
              idempotency_key: uploadId,
              key,
              size: file.size,
              mime_type: file.type || 'application/octet-stream',
            },
            { signal }
          )
          url = base + '/' + data.id
          session = data
          probe = data.state === 'active' && data.offset > 0
        }
        if (probe) {
          session = (await api.get<Session>(url, { signal })).data
          probe = false
        }
        if (!session || session.state === 'aborted') throw new Error('Upload expired')
        if (session.state === 'done') return true
        const { offset, min_chunk } = session
        onProgress?.(offset)
        const size = min_chunk >= 5 * 1024 * 1024 ? MAX_CHUNK : chunks.next(file.size)
        const part = file.slice(offset, offset + size)
        const start = Date.now()
        const { data } = await api.put<Session>(url + '/chunk', part, {
          headers: { 'Content-Type': 'application/octet-stream', 'Upload-Offset': String(offset) },
          signal,
          onUploadProgress: ({ loaded }) => onProgress?.(offset + loaded),
        })
        if (data.state === 'active' && data.offset <= offset) throw new Error('Upload stalled')
        chunks.done(size, part.size, Date.now() - start)
        session = data
        failures = 0
      } catch (error) {
        if (!url && isAxiosError(error) && error.response?.status === 501) return false
        if (signal?.aborted || !retryable(error) || failures >= 4) throw error
        chunks.failed(chunks.next(file.size))
        probe = Boolean(url)
        await sleep(500 * 2 ** failures++, signal)
      }
    }
  } finally {
    if (signal?.aborted && url) await abortUpload(api, url)
  }
}
