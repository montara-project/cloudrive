import { AUTH_STORAGE_KEYS } from '@cloudrive/shared/constants'

import { env } from '@/config/env'

import type { Preferences } from '../models/account-directory'
import type { StorageAccountResources } from './types/storage-account'

import { ClientFetchApi } from '../client-fetch'

const api = new ClientFetchApi({
  baseURL: String(env.API_URL),
  storageKey: AUTH_STORAGE_KEYS.AUTH_STORAGE,
}).default

const storageAccountResources = (): StorageAccountResources => {
  return {
    // The server requires the workspace_id query parameter.
    list: (workspaceId, params) => {
      return api.get(`/v1/storage/accounts`, {
        params: { workspace_id: workspaceId, ...params },
      })
    },
    summary: (workspaceId) =>
      api.get('/v1/storage/accounts/summary', { params: { workspace_id: workspaceId } }),
    connect: (reqBody) => {
      return api.post(`/v1/storage/accounts`, reqBody)
    },
    testConnection: (reqBody, signal) => {
      return api.post(
        `/v1/storage/accounts/test-connection`,
        reqBody,
        signal ? { signal } : undefined
      )
    },
    get: (accountId) => {
      return api.get(`/v1/storage/accounts/${accountId}`)
    },
    update: (accountId, reqBody) => {
      return api.patch(`/v1/storage/accounts/${accountId}`, reqBody)
    },
    rotate: (accountId, credentials, edit) => {
      return api.put(`/v1/storage/accounts/${accountId}/credentials`, { ...edit, credentials })
    },
    disconnect: (accountId) => {
      return api.delete(`/v1/storage/accounts/${accountId}`)
    },
    authorizeOAuth: (providerSlug, workspaceId) => {
      return api.post(`/v1/storage/oauth/${providerSlug}/authorize`, {
        workspace_id: workspaceId,
      })
    },
    refreshOAuth: (accountId) => {
      return api.post(`/v1/storage/accounts/${accountId}/refresh`)
    },
    quota: (accountId) => {
      return api.get(`/v1/storage/accounts/${accountId}/quota`)
    },
  }
}

export const storageAccountServices = {
  ...storageAccountResources(),
  directory: async (workspace_id: string) =>
    (
      await api.get<{ data: Preferences }>('/v1/storage/accounts/directory', {
        params: { workspace_id },
      })
    ).data.data,
  saveDirectory: async (workspace_id: string, prefs: Preferences) =>
    (
      await api.put<{ data: Preferences }>('/v1/storage/accounts/directory', prefs, {
        params: { workspace_id },
      })
    ).data.data,
}
