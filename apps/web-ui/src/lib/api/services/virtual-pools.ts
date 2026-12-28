import { AUTH_STORAGE_KEYS } from '@cloudrive/shared/constants'

import { env } from '@/config/env'

import type { VirtualPoolInput } from '../dtos/virtual-pools'
import type { VirtualEntry, VirtualFiles, VirtualPool } from '../models/virtual-pools'

import { ClientFetchApi } from '../client-fetch'
import { download } from './s3'

const api = new ClientFetchApi({
  baseURL: String(env.API_URL),
  storageKey: AUTH_STORAGE_KEYS.AUTH_STORAGE,
}).default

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
  ) =>
    (
      await api.put<Data<VirtualEntry>>(base(ws, id, '/upload'), file, {
        params: {
          key: options.key,
          upload_id: options.uploadId,
          replace: options.replace || undefined,
        },
        signal: options.signal,
        timeout: 0,
        onUploadProgress: ({ loaded }) => options.onProgress?.(loaded),
        headers: { 'Content-Type': 'application/octet-stream' },
      })
    ).data.data,
  download: (ws: string, id: string, key: string, filename: string) =>
    download(base(ws, id, '/download'), key, filename),
  removeFile: async (ws: string, id: string, key: string) => {
    await api.delete(base(ws, id, '/files'), { params: { key } })
  },
}
