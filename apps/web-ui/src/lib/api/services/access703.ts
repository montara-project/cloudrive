import { AUTH_STORAGE_KEYS } from '@cloudrive/shared/constants'

import { env } from '@/config/env'

import type { Change703, Item703, Page703, Scope703 } from '../dtos/access703'

import { ClientFetchApi } from '../client-fetch'

const api = new ClientFetchApi({
  baseURL: String(env.API_URL),
  storageKey: AUTH_STORAGE_KEYS.AUTH_STORAGE,
}).default
const base = ({ wsId, account }: Scope703) => `/v1/workspaces/${wsId}/drive/${account}/access/`
export const access703 = {
  item: async (scope: Scope703, id: string) =>
    (await api.get<{ data: Item703 }>(base(scope) + 'item', { params: { id } })).data.data,
  list: async (scope: Scope703, id: string, page: string) =>
    (
      await api.get<{ data: Page703 }>(base(scope) + (id ? 'children' : 'drives'), {
        params: { id, page },
      })
    ).data.data,
  change: async (scope: Scope703, body: Change703) => {
    // Prevent ClientFetchApi from replaying this write after token rotation.
    const config = { _authRetried: true, timeout: 45000 }
    await api.post(base(scope) + 'change', body, config)
  },
}
