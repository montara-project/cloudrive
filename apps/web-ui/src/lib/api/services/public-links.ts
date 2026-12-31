import { AUTH_STORAGE_KEYS } from '@cloudrive/shared/constants'

import { env } from '@/config/env'

import type { PublicLink } from '../models/public-link'

import { ClientFetchApi } from '../client-fetch'

const api = new ClientFetchApi({ baseURL: env.API_URL, storageKey: AUTH_STORAGE_KEYS.AUTH_STORAGE })
  .default
const path = (ws: string) => '/v1/workspaces/' + ws + '/public-links'
export const publicLinks = {
  list: (ws: string) => api.get<{ data: PublicLink[] }>(path(ws)),
  revoke: (ws: string, id: string) => api.delete(path(ws) + '/' + id),
}
