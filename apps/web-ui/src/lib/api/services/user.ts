import { AUTH_STORAGE_KEYS } from '@cloudrive/shared/constants'

import { env } from '@/config/env'

import type { UserResources } from './types/user'

import { ClientFetchApi } from '../client-fetch'

const api = new ClientFetchApi({
  baseURL: String(env.API_URL),
  storageKey: AUTH_STORAGE_KEYS.AUTH_STORAGE,
}).default

const userResources = (): UserResources => {
  return {
    updateMe: (reqBody) => {
      return api.patch(`/v1/me`, reqBody)
    },
  }
}

export const userServices = {
  ...userResources(),
}
