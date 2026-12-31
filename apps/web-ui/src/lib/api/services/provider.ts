import { AUTH_STORAGE_KEYS } from '@cloudrive/shared/constants'

import { env } from '@/config/env'

import type { ProviderResources } from './types/provider'

import { ClientFetchApi } from '../client-fetch'

const api = new ClientFetchApi({
  baseURL: String(env.API_URL),
  storageKey: AUTH_STORAGE_KEYS.AUTH_STORAGE,
}).default

const providerResources = (): ProviderResources => {
  return {
    presets: (wsId) => api.get('/v1/storage/provider-presets', { params: { workspace_id: wsId } }),
    addPresets: (wsId, values) =>
      api.post('/v1/storage/provider-presets', values, { params: { workspace_id: wsId } }),
    list: (params) => {
      return api.get(`/v1/providers`, { params })
    },
  }
}

export const providerServices = {
  ...providerResources(),
}
