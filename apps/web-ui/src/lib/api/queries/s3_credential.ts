import type { PaginateDto } from '@cloudrive/shared/dtos'

import { DEFAULT_PAGINATE } from '@cloudrive/shared/constants'
import { mutationOptions, queryOptions } from '@tanstack/react-query'

import { getQueryClient } from '@/lib/providers/query-client'

import { services } from '../services'
import { loadAccounts } from './load-accounts'

export const LIST_S3_CREDENTIAL_QUERY_KEY = (wsId: string, params?: PaginateDto) => {
  return ['s3/credentials', wsId, params]
}

const list = (wsId: string, params?: PaginateDto) =>
  queryOptions({
    queryKey: LIST_S3_CREDENTIAL_QUERY_KEY(wsId, params),
    queryFn: async () => {
      const pagination = {
        offset: params?.offset ?? DEFAULT_PAGINATE.offset,
        limit: params?.limit ?? DEFAULT_PAGINATE.limit,
        order_by: params?.order_by,
        order: params?.order,
      }

      const res = await services.s3.credentials.list(wsId, pagination)
      return res.data
    },
    enabled: !!wsId,
  })

const create = (wsId: string) =>
  mutationOptions({
    mutationFn: async (reqBody: { label?: string }) => {
      const res = await services.s3.credentials.create(wsId, reqBody)
      return res.data
    },
    onSuccess: () => {
      getQueryClient().invalidateQueries({ queryKey: ['s3/credentials', wsId] })
    },
  })

const revoke = (wsId: string) =>
  mutationOptions({
    mutationFn: async (credentialId: string) => {
      const res = await services.s3.credentials.revoke(wsId, credentialId)
      return res.data
    },
    onSuccess: () => {
      getQueryClient().invalidateQueries({ queryKey: ['s3/credentials', wsId] })
    },
  })

export const s3CredentialQueries = {
  all: (wsId: string) =>
    queryOptions({
      queryKey: ['s3/credentials', wsId, 'all'],
      queryFn: () => loadAccounts(wsId, services.s3.credentials.list),
      enabled: !!wsId,
    }),
  list,
  create,
  revoke,
} as const
