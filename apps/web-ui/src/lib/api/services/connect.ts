import type { AxiosItemResponse } from '@cloudrive/shared/types'

import { AUTH_STORAGE_KEYS } from '@cloudrive/shared/constants'

import { env } from '@/config/env'

import type { ConnectAuthorizeDto } from '../dtos/connect/schema'
import type { Models } from '../models'

import { ClientFetchApi } from '../client-fetch'

const api = new ClientFetchApi({
  baseURL: String(env.API_URL),
  storageKey: AUTH_STORAGE_KEYS.AUTH_STORAGE,
}).default

export const connectServices = {
  app: (client_id: string, redirect_uri: string): Promise<AxiosItemResponse<Models.ConnectApp>> =>
    api.get('/v1/connect/app', { params: { client_id, redirect_uri } }),
  authorize: (reqBody: ConnectAuthorizeDto): Promise<AxiosItemResponse<{ code: string }>> =>
    api.post('/v1/connect/authorize', reqBody),
}
