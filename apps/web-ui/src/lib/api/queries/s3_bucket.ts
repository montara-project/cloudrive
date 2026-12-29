import type { PaginateDto } from '@cloudrive/shared/dtos'

import { DEFAULT_PAGINATE } from '@cloudrive/shared/constants'
import { infiniteQueryOptions, mutationOptions, queryOptions } from '@tanstack/react-query'

import { getQueryClient } from '@/lib/providers/query-client'

import type { DriveEntry } from '../services/types/s3'

import { services } from '../services'

export const LIST_S3_BUCKET_QUERY_KEY = (wsId: string, params?: PaginateDto) => {
  return ['s3/buckets', wsId, params]
}

export const RECENT_S3_FILES_QUERY_KEY = (wsId: string, params?: PaginateDto) => {
  return ['s3/recent-files', wsId, params]
}

const list = (wsId: string, params?: PaginateDto) =>
  queryOptions({
    queryKey: LIST_S3_BUCKET_QUERY_KEY(wsId, params),
    queryFn: async () => {
      const pagination = {
        offset: params?.offset ?? DEFAULT_PAGINATE.offset,
        limit: params?.limit ?? DEFAULT_PAGINATE.limit,
        order_by: params?.order_by,
        order: params?.order,
      }

      const res = await services.s3.buckets.list(wsId, pagination)
      return res.data
    },
    enabled: !!wsId,
  })

const recentFiles = (wsId: string) =>
  infiniteQueryOptions({
    queryKey: RECENT_S3_FILES_QUERY_KEY(wsId),
    initialPageParam: 0,
    queryFn: async ({ pageParam }) =>
      (await services.s3.buckets.recentFiles(wsId, { offset: pageParam, limit: 100 })).data,
    getNextPageParam: ({ data, metadata }, _, offset) => {
      const next = offset + data.length
      return data.length && next < (metadata.total ?? 0) ? next : undefined
    },
    enabled: !!wsId,
    staleTime: 60_000,
    retry: false,
  })

// Local bookmarks can refer to accounts without a gateway bucket.
const starredFolder = (wsId: string, account: string, prefix: string) =>
  queryOptions({
    queryKey: ['drive', wsId, 'starred', prefix, account],
    queryFn: async () => {
      const entries: DriveEntry[] = []
      for (;;) {
        const { data: page } = await services.s3.drive.list(wsId, {
          account,
          prefix,
          offset: entries.length,
          limit: 100,
        })
        entries.push(...page.data)
        if (!page.data.length || entries.length >= (page.metadata.total ?? 0)) return entries
      }
    },
    enabled: !!wsId,
    retry: false,
  })

const create = (wsId: string) =>
  mutationOptions({
    mutationFn: async (reqBody: {
      name: string
      storage_account_id: string
      root_prefix?: string
    }) => {
      const res = await services.s3.buckets.create(wsId, reqBody)
      return res.data
    },
    onSuccess: () => {
      getQueryClient().invalidateQueries({ queryKey: ['s3/buckets', wsId] })
      getQueryClient().invalidateQueries({ queryKey: ['s3/recent-files', wsId] })
    },
  })

const del = (wsId: string) =>
  mutationOptions({
    mutationFn: async (bucketId: string) => {
      const res = await services.s3.buckets.delete(wsId, bucketId)
      return res.data
    },
    onSuccess: () => {
      getQueryClient().invalidateQueries({ queryKey: ['s3/buckets', wsId] })
      getQueryClient().invalidateQueries({ queryKey: ['s3/recent-files', wsId] })
    },
  })

export const s3BucketQueries = {
  list,
  recentFiles,
  starredFolder,
  config: () =>
    queryOptions({
      queryKey: ['s3/config'],
      queryFn: async () => (await services.s3.buckets.config()).data.data,
      retry: false,
    }),
  create,
  delete: del,
} as const
