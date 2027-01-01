import { AUTH_STORAGE_KEYS } from '@cloudrive/shared/constants'

import { env } from '@/config/env'

import type { Collection, CollectionItem, NewCollectionItem } from '../models/collection'

import { ClientFetchApi } from '../client-fetch'

const api = new ClientFetchApi({ baseURL: env.API_URL, storageKey: AUTH_STORAGE_KEYS.AUTH_STORAGE })
  .default
const path = (ws: string, id = '') => `/v1/workspaces/${ws}/collections${id && '/' + id}`

export type CollectionPage = {
  data: CollectionItem[]
  metadata: { total: number; offset: number; limit: number; name: string }
}

export const collectionServices = {
  list: async (ws: string, signal: AbortSignal) =>
    (await api.get<{ data: Collection[] }>(path(ws), { signal })).data.data,
  create: async (ws: string, name: string) =>
    (await api.post<{ data: Collection }>(path(ws), { name })).data.data,
  rename: (ws: string, id: string, name: string) => api.patch(path(ws, id), { name }),
  delete: (ws: string, id: string) => api.delete(path(ws, id)),
  items: async (ws: string, id: string, offset: number, signal: AbortSignal) =>
    (
      await api.get<CollectionPage>(path(ws, id) + '/items', {
        params: { offset, limit: 100 },
        signal,
      })
    ).data,
  add: (ws: string, id: string, item: NewCollectionItem) => api.post(path(ws, id) + '/items', item),
  remove: (ws: string, id: string, item: string) => api.delete(`${path(ws, id)}/items/${item}`),
}
