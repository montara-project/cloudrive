import { AUTH_STORAGE_KEYS } from '@cloudrive/shared/constants'
import { isAxiosError } from 'axios'

import { ChunkSizer } from '@/components/block/pools/pool-chunk'
import { sleep } from '@/components/block/pools/pool-rate'
import { env } from '@/config/env'

import type { VirtualPoolInput } from '../dtos/virtual-pools'
import type { VirtualFiles, VirtualPool } from '../models/virtual-pools'

import { ClientFetchApi } from '../client-fetch'
import { download } from './s3'

const api = new ClientFetchApi({
  baseURL: String(env.API_URL),
  storageKey: AUTH_STORAGE_KEYS.AUTH_STORAGE,
}).default

type Session = { id: string; offset: number; state: 'uploading' | 'completed' | 'canceled' }
type Data<T> = { data: T }
const base = (ws: string, id = '', path = '') =>
  `/v1/workspaces/${encodeURIComponent(ws)}/virtual-pools${id && `/${encodeURIComponent(id)}`}${path}`

export const virtualPoolServices = {
  list: async (ws: string, signal: AbortSignal) =>
    (await api.get<Data<VirtualPool[]>>(base(ws), { signal })).data.data,
  get: async (ws: string, id: string, signal: AbortSignal) =>
    (await api.get<Data<VirtualPool>>(base(ws, id), { signal })).data.data,
  create: async (ws: string, body: VirtualPoolInput) =>
    (await api.post<Data<VirtualPool>>(base(ws), body)).data.data,
  update: async (ws: string, id: string, body: VirtualPoolInput) =>
    (await api.patch<Data<VirtualPool>>(base(ws, id), body)).data.data,
  remove: async (ws: string, id: string) => {
    await api.delete(base(ws, id))
  },
  files: async (ws: string, id: string, prefix: string, cursor: string, signal: AbortSignal) =>
    (
      await api.get<VirtualFiles>(base(ws, id, '/files'), {
        params: { prefix: prefix || undefined, cursor: cursor || undefined },
        signal,
      })
    ).data,
  upload: async (
    ws: string,
    id: string,
    file: File,
    options: {
      key: string
      uploadId?: string
      replace?: boolean
      signal?: AbortSignal
      onProgress?: (loaded: number) => void
    }
  ) => {
    const { signal, onProgress } = options
    const url = base(ws, id, '/uploads')
    const input = {
      key: options.key,
      size: file.size,
      idempotency_key: options.uploadId ?? crypto.randomUUID(),
      replace: options.replace,
    }
    const chunks = new ChunkSizer()
    let session: Session | undefined
    let failures = 0
    try {
      while (true) {
        signal?.throwIfAborted()
        const size = chunks.next(file.size)
        try {
          if (!session) session = (await api.post<Data<Session>>(url, input, { signal })).data.data
          else if (failures)
            session = (await api.get<Data<Session>>(`${url}/${session.id}`, { signal })).data.data
          if (session.state === 'completed') return
          if (session.state !== 'uploading') throw new Error('Upload canceled')
          const { offset } = session
          onProgress?.(offset)
          const body = file.slice(offset, offset + size)
          const start = Date.now()
          session = (
            await api.put<Data<Session>>(`${url}/${session.id}/chunk`, body, {
              signal,
              timeout: 0,
              headers: {
                'Content-Type': 'application/octet-stream',
                'Upload-Offset': String(offset),
              },
              onUploadProgress: ({ loaded }) => onProgress?.(offset + loaded),
            })
          ).data.data
          chunks.done(size, body.size, Date.now() - start)
          failures = 0
          if (session.state === 'completed') return
        } catch (error) {
          if (signal?.aborted || !isAxiosError(error)) throw error
          const status = error.response?.status
          const mismatch = status === 409 && error.response?.data?.code === 'offset_mismatch'
          if (status === 413) {
            if (!chunks.refused(size)) throw error
          } else if (status && !mismatch && status !== 423 && status !== 429 && status < 500)
            throw error
          else chunks.failed(size)
          if (++failures > 5) {
            if (mismatch) throw new Error('Upload offset changed. Retry to continue.')
            throw error
          }
          await sleep(500 * 2 ** (failures - 1), signal)
        }
      }
    } finally {
      if (signal?.aborted && session?.state === 'uploading')
        void api.delete(`${url}/${session.id}`).catch(() => {})
    }
  },
  download: (ws: string, id: string, key: string, filename: string) =>
    download(base(ws, id, '/download'), key, filename),
  removeFile: async (ws: string, id: string, key: string) => {
    await api.delete(base(ws, id, '/files'), { params: { key } })
  },
}
