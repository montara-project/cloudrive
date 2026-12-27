import { AUTH_STORAGE_KEYS } from '@cloudrive/shared/constants'

import { env } from '@/config/env'

import type { TransferInput, TransferStatus } from '../dtos/transfer702'

import { ClientFetchApi } from '../client-fetch'

const api = new ClientFetchApi({
  baseURL: String(env.API_URL),
  storageKey: AUTH_STORAGE_KEYS.AUTH_STORAGE,
}).default

export function transferService(ws: string, account: string) {
  const base = `/v1/workspaces/${encodeURIComponent(ws)}/drive/${encodeURIComponent(account)}/transfer/`
  type Result = { data: TransferStatus }
  // Disable the shared 401 interceptor's automatic POST replay.
  const once = { _authRetried: true, timeout: 300000 }
  return {
    start: (input: TransferInput) => api.post<Result>(base + 'start', input, once),
    status: (job: string, signal?: AbortSignal) =>
      api.get<Result>(base + 'status', { params: { job }, signal, timeout: 15000 }),
    cancel: (job: string) =>
      api.post<Result>(base + 'cancel', null, { ...once, params: { job }, timeout: 15000 }),
  }
}
