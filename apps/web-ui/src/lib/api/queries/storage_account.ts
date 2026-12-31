import { DEFAULT_PAGINATE } from '@cloudrive/shared/constants'
import { mutationOptions, queryOptions } from '@tanstack/react-query'

import { getQueryClient } from '@/lib/providers/query-client'

import type {
  ConnectStorageAccountBody,
  StorageListParams,
  TestStorageConnectionBody,
} from '../services/types/storage-account'
import type { GetBaseParams } from './types/param'

import { services } from '../services'
import { loadAccounts } from './load-accounts'

export const LIST_STORAGE_ACCOUNT_QUERY_KEY = (wsId: string, params?: StorageListParams) => {
  return ['storage/accounts', wsId, params]
}

export const GET_STORAGE_ACCOUNT_QUERY_KEY = (id: string) => {
  return ['storage/accounts/id', id]
}

const list = (wsId: string, params?: StorageListParams) =>
  queryOptions({
    queryKey: LIST_STORAGE_ACCOUNT_QUERY_KEY(wsId, params),
    queryFn: async () => {
      const pagination = {
        ...params,
        offset: params?.offset ?? DEFAULT_PAGINATE.offset,
        limit: params?.limit ?? DEFAULT_PAGINATE.limit,
        order_by: params?.order_by,
        order: params?.order,
      }

      const res = await services.storageAccount.list(wsId, pagination)
      return res.data
    },
    enabled: !!wsId,
  })

const summary = (wsId: string) =>
  queryOptions({
    queryKey: ['storage/accounts', wsId, 'summary'],
    enabled: !!wsId,
    queryFn: async () => (await services.storageAccount.summary(wsId)).data.data,
  })

const all = (wsId: string) =>
  queryOptions({
    queryKey: ['storage/accounts', wsId, 'all'],
    enabled: !!wsId,
    queryFn: () => loadAccounts(wsId, services.storageAccount.list),
  })

const get = (params: GetBaseParams) =>
  queryOptions({
    queryKey: GET_STORAGE_ACCOUNT_QUERY_KEY(params.id),
    queryFn: async () => {
      const res = await services.storageAccount.get(params.id)
      return res.data
    },
  })

const connect = () =>
  mutationOptions({
    mutationFn: async (reqBody: ConnectStorageAccountBody) => {
      const res = await services.storageAccount.connect(reqBody)
      return res.data
    },
    onSuccess: (account) => {
      getQueryClient().invalidateQueries({
        queryKey: ['storage/accounts', account.data.workspace_id],
      })
    },
  })

const testConnection = () =>
  mutationOptions({
    mutationFn: async ({
      signal,
      ...reqBody
    }: TestStorageConnectionBody & { signal?: AbortSignal }) => {
      const res = await services.storageAccount.testConnection(reqBody, signal)
      return res.data
    },
  })

const update = (wsId: string) =>
  mutationOptions({
    mutationFn: async ({
      accountId,
      ...reqBody
    }: {
      accountId: string
      confirm_duplicate?: boolean
      display_name?: string
      status?: string
      settings?: Record<string, unknown>
    }) => {
      const res = await services.storageAccount.update(accountId, reqBody)
      return res.data
    },
    onSuccess: (_, { accountId }) => {
      getQueryClient().invalidateQueries({ queryKey: [...STORAGE_QUOTA_QUERY_KEY, accountId] })
      getQueryClient().invalidateQueries({ queryKey: ['storage/accounts', wsId] })
    },
  })

const rotate = (wsId: string) =>
  mutationOptions({
    mutationFn: async ({
      accountId,
      credentials,
      ...edit
    }: {
      confirm_duplicate?: boolean
      display_name?: string
      status?: string
      settings?: Record<string, unknown>
      accountId: string
      credentials: Record<string, unknown>
    }) => {
      const res = await services.storageAccount.rotate(accountId, credentials, edit)
      return res.data
    },
    onSuccess: (_, { accountId }) => {
      getQueryClient().invalidateQueries({ queryKey: [...STORAGE_QUOTA_QUERY_KEY, accountId] })
      getQueryClient().invalidateQueries({ queryKey: ['storage/accounts', wsId] })
    },
  })

const disconnect = (wsId: string) =>
  mutationOptions({
    mutationFn: async (accountId: string) => {
      const res = await services.storageAccount.disconnect(accountId)
      return res.data
    },
    onSuccess: () => {
      getQueryClient().invalidateQueries({ queryKey: ['storage/accounts', wsId] })
    },
  })

// authorizeOAuth calls the server-side authorize endpoint and sends the
// browser to the provider's consent screen. The provider redirects back to
// the server's callback, which 302s to /storage?connected=…&status=….
const authorizeOAuth = () =>
  mutationOptions({
    mutationFn: async ({ providerSlug, wsId }: { providerSlug: string; wsId: string }) => {
      const res = await services.storageAccount.authorizeOAuth(providerSlug, wsId)
      return res.data.data
    },
    onSuccess: (payload) => {
      window.location.href = payload.authorization_url
    },
  })

const refreshOAuth = (wsId: string) =>
  mutationOptions({
    mutationFn: async (accountId: string) => {
      const res = await services.storageAccount.refreshOAuth(accountId)
      return res.data
    },
    onSuccess: () => {
      getQueryClient().invalidateQueries({ queryKey: ['storage/accounts', wsId] })
    },
  })

export const STORAGE_QUOTA_QUERY_KEY = ['storage/accounts/quota'] as const

// Share two network slots across pages, manual refreshes and the Drive picker.
const waiting: Array<() => void> = []
let running = 0
async function fetchQuota(accountId: string) {
  if (running >= 2) await new Promise<void>((resolve) => waiting.push(resolve))
  else running++
  try {
    return (await services.storageAccount.quota(accountId)).data.data
  } finally {
    const next = waiting.shift()
    if (next) next()
    else running--
  }
}

const quota = (accountId: string) =>
  queryOptions({
    queryKey: [...STORAGE_QUOTA_QUERY_KEY, accountId],
    queryFn: () => fetchQuota(accountId),
    refetchInterval: (query) => (query.state.data?.pending ? 2000 : false),
    enabled: !!accountId,
  })

export const storageAccountQueries = {
  all,
  summary,
  list,
  get,
  connect,
  testConnection,
  update,
  rotate,
  disconnect,
  authorizeOAuth,
  refreshOAuth,
  quota,
} as const
