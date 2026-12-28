import { AUTH_STORAGE_KEYS } from '@cloudrive/shared/constants'

import { env } from '@/config/env'

import type { CreatePoolDto, CreatePoolUploadDto, UpdatePoolDto } from '../dtos/pools'
import type {
  Pool,
  PoolDiscovery,
  PoolEvent,
  PoolFiles,
  PoolFolder,
  PoolSuggestions,
  PoolUpload,
} from '../models/pools'

import { ClientFetchApi } from '../client-fetch'

const api = new ClientFetchApi({
  baseURL: String(env.API_URL),
  storageKey: AUTH_STORAGE_KEYS.AUTH_STORAGE,
}).default

type Data<T> = { data: T }
const base = (wsId: string, path = '') => `/v1/workspaces/${wsId}/pools${path}`

export const poolServices = {
  list: async (wsId: string, signal: AbortSignal) =>
    (await api.get<Data<Pool[]>>(base(wsId), { signal })).data.data,
  get: async (wsId: string, id: string, signal: AbortSignal) =>
    (await api.get<Data<Pool>>(base(wsId, `/${id}`), { signal })).data.data,
  refresh: async (wsId: string, id: string) =>
    (await api.post<Data<Pool>>(base(wsId, `/${id}/refresh`))).data.data,
  create: async (wsId: string, body: CreatePoolDto) =>
    (await api.post<Data<Pool>>(base(wsId), body)).data.data,
  update: async (wsId: string, id: string, body: UpdatePoolDto) =>
    (await api.patch<Data<Pool>>(base(wsId, `/${id}`), body)).data.data,
  delete: async (wsId: string, id: string) => {
    await api.delete(base(wsId, `/${id}`))
  },
  folders: async (wsId: string, account_id: string, page_token: string, signal: AbortSignal) =>
    (
      await api.get<Data<PoolFolder[]> & { metadata: { next_page_token: string } }>(
        base(wsId, '/folders'),
        { params: { account_id, page_token: page_token || undefined }, signal }
      )
    ).data,
  discover: async (wsId: string, folder: string, signal: AbortSignal) =>
    (await api.get<Data<PoolDiscovery>>(base(wsId, '/discover'), { params: { folder }, signal }))
      .data.data,
  suggestions: async (wsId: string, signal: AbortSignal) =>
    (await api.get<PoolSuggestions>(base(wsId, '/suggestions'), { signal })).data,
  files: async (
    wsId: string,
    id: string,
    params: { folder_id?: string; offset: number; limit: number },
    signal: AbortSignal
  ) => (await api.get<PoolFiles>(base(wsId, `/${id}/files`), { params, signal })).data,
  history: async (wsId: string, pool_id: string | undefined, page: number, signal: AbortSignal) =>
    (
      await api.get<Data<PoolEvent[]> & { metadata: { total: number } }>(base(wsId, '/history'), {
        params: { pool_id, page },
        signal,
      })
    ).data,
}

export function poolUploadApi(wsId: string, poolId: string) {
  const url = base(wsId, `/${poolId}/uploads`)
  return {
    create: async (body: CreatePoolUploadDto) =>
      (await api.post<Data<PoolUpload>>(url, body)).data.data,
    chunk: async (id: string, offset: number, body: Blob, signal: AbortSignal) =>
      (
        await api.put<Data<PoolUpload>>(`${url}/${id}/chunk`, body, {
          params: { offset },
          headers: { 'Content-Type': 'application/octet-stream' },
          signal,
        })
      ).data.data,
    status: async (id: string) => (await api.get<Data<PoolUpload>>(`${url}/${id}`)).data.data,
    cancel: async (id: string) =>
      (await api.post<Data<PoolUpload>>(`${url}/${id}/cancel`)).data.data,
  }
}
export type PoolUploadApi = ReturnType<typeof poolUploadApi>
