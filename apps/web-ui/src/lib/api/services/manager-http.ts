import { AUTH_STORAGE_KEYS } from '@cloudrive/shared/constants'

import { env } from '@/config/env'

import { ClientFetchApi } from '../client-fetch'

const api = new ClientFetchApi({
  baseURL: String(env.API_URL),
  storageKey: AUTH_STORAGE_KEYS.AUTH_STORAGE,
}).default

const url = (wsId: string, path: string) =>
  `/v1/workspaces/${encodeURIComponent(wsId)}/manager/${path}`

export const managerHttp = {
  get: async <T>(wsId: string, path: string, params?: object, signal?: AbortSignal) =>
    (await api.get<{ data: T }>(url(wsId, path), { params, signal })).data.data,
  /** Keeps the list metadata next to the data. */
  page: async <T>(wsId: string, path: string, params?: object, signal?: AbortSignal) =>
    (await api.get<T>(url(wsId, path), { params, signal })).data,
  post: async <T>(wsId: string, path: string, body?: object, signal?: AbortSignal) =>
    (await api.post<{ data: T }>(url(wsId, path), body, { signal })).data.data,
  put: async <T>(wsId: string, path: string, body: object) =>
    (await api.put<{ data: T }>(url(wsId, path), body)).data.data,
}

// Access and storage change outside Cloudrive, so nothing is reused between visits.
export const managerLive = {
  retry: false,
  staleTime: 0,
  gcTime: 0,
  refetchOnWindowFocus: false,
} as const
