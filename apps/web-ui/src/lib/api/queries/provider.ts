import type { PaginateDto } from '@cloudrive/shared/dtos'

import { DEFAULT_PAGINATE } from '@cloudrive/shared/constants'
import { mutationOptions, queryOptions } from '@tanstack/react-query'

import { getQueryClient } from '@/lib/providers/query-client'

import type { ProviderPreset } from '../dtos/provider-presets'

import { services } from '../services'

export const LIST_PROVIDER_QUERY_KEY = (params?: PaginateDto) => {
  return ['providers', params]
}

const list = (params?: PaginateDto) =>
  queryOptions({
    queryKey: LIST_PROVIDER_QUERY_KEY(params),
    queryFn: async () => {
      const pagination = {
        offset: params?.offset ?? DEFAULT_PAGINATE.offset,
        limit: params?.limit ?? DEFAULT_PAGINATE.limit,
        order_by: params?.order_by,
        order: params?.order,
      }

      const res = await services.provider.list(pagination)
      return res.data
    },
    staleTime: 5 * 60 * 1000,
  })

const presets = (wsId: string) =>
  queryOptions({
    queryKey: ['storage/provider-presets', wsId],
    queryFn: async () => (await services.provider.presets(wsId)).data.data,
    enabled: !!wsId,
    retry: false,
  })

const addPresets = (wsId: string) =>
  mutationOptions({
    mutationFn: async (values: ProviderPreset[]) =>
      (await services.provider.addPresets(wsId, values)).data.data,
    onSettled: () => getQueryClient().invalidateQueries({ queryKey: presets(wsId).queryKey }),
  })

export const providerQueries = {
  presets,
  addPresets,
  list,
} as const
