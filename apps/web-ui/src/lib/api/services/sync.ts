import { AUTH_STORAGE_KEYS } from '@cloudrive/shared/constants'

import { env } from '@/config/env'

import { ClientFetchApi } from '../client-fetch'

const api = new ClientFetchApi({
  baseURL: String(env.API_URL),
  storageKey: AUTH_STORAGE_KEYS.AUTH_STORAGE,
}).default

export type SyncAction = 'sync' | 'retry' | 'pause' | 'resume' | 'reindex'
export type SyncControl = { account_id: string; action: SyncAction }
type SyncHistory = {
  data: { account_id: string; action: string; created_at: string; reason?: string }[]
  metadata: { total: number }
}

export async function syncHistory(
  wsId: string,
  account: string | null,
  page: number,
  signal: AbortSignal
) {
  const response = await api.get<SyncHistory>(`/v1/workspaces/${wsId}/drive/categories/history`, {
    params: { account_id: account, page },
    signal,
  })
  return response.data
}

export async function controlSync(wsId: string, command: SyncControl) {
  await api.post(`/v1/workspaces/${wsId}/drive/categories/control`, command)
}

export type StorageSample = {
  measured_at: string
  entries: number
  unique_files: number
  estimated_bytes: number
}

// One sample per UTC day, oldest first. Owners and admins only.
export async function indexStorage(wsId: string, signal: AbortSignal) {
  const response = await api.get<{ data: StorageSample[] }>(
    `/v1/workspaces/${wsId}/drive/categories/storage`,
    { signal }
  )
  return response.data.data
}

export async function measureIndexStorage(wsId: string) {
  const response = await api.post<{ data: StorageSample[] }>(
    `/v1/workspaces/${wsId}/drive/categories/storage`
  )
  return response.data.data
}
