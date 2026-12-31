import { AUTH_STORAGE_KEYS } from '@cloudrive/shared/constants'

import { env } from '@/config/env'

import type { CreateUploadLinkDto } from '../dtos/link-guards'
import type { UploadLink } from '../models/upload-link'

import { ClientFetchApi } from '../client-fetch'

const api = new ClientFetchApi({ baseURL: env.API_URL, storageKey: AUTH_STORAGE_KEYS.AUTH_STORAGE })
  .default
const path = (ws: string, pool: string) => `/v1/workspaces/${ws}/pools/${pool}/upload-links`

export const uploadLinks = {
  list: async (ws: string, pool: string, signal: AbortSignal) =>
    (await api.get<{ data: UploadLink[] }>(path(ws, pool), { signal })).data.data,
  create: async (ws: string, pool: string, body: CreateUploadLinkDto) =>
    (await api.post<{ data: { token: string } }>(path(ws, pool), body)).data.data.token,
  revoke: (ws: string, pool: string, id: string) => api.delete(`${path(ws, pool)}/${id}`),
}
