import { infiniteQueryOptions, mutationOptions, queryOptions } from '@tanstack/react-query'

import type { DriveAction, MetadataView } from '../services/types/s3'

import { services } from '../services'

export const DRIVE_LIST_QUERY_KEY = (wsId: string, prefix?: string, account?: string) => {
  return ['drive', wsId, prefix ?? '', account ?? '']
}

// driveEntries lists one level of the workspace's provider drives. The
// provider fan-out is the server's concern — this query just caches the
// merged listing per prefix for the My Drive browser.
const list = (wsId: string, prefix?: string, account?: string) =>
  queryOptions({
    queryKey: DRIVE_LIST_QUERY_KEY(wsId, prefix, account),
    queryFn: async () => {
      const res = await services.s3.drive.list(wsId, { prefix, account, limit: 200 })
      return res.data
    },
    enabled: !!wsId,
    staleTime: 60 * 1000,
    retry: false,
  })

export const driveQueries = {
  list,
  metadata: (wsId: string, account: string, view: MetadataView, term = '') =>
    infiniteQueryOptions({
      queryKey: ['drive', wsId, 'metadata', account, view, term],
      initialPageParam: '',
      queryFn: async ({ pageParam, signal }) =>
        (await services.s3.drive.metadata(wsId, { account, view, term, token: pageParam }, signal))
          .data,
      getNextPageParam: (page, _, __, tokens) => {
        const next = page.metadata.next_token
        return typeof next === 'string' && next && !tokens.includes(next) ? next : undefined
      },
      enabled: !!wsId && !!account && (view !== 'search' || !!term),
      retry: false,
    }),
  execute: (wsId: string, onChange: (wsId: string, request: DriveAction) => void) =>
    mutationOptions({
      mutationFn: (request: DriveAction) => services.s3.drive.execute(wsId, request),
      onSuccess: async (_, request, _result, { client }) => {
        if (request.action === 'download') return
        onChange(wsId, request)
        await Promise.all([
          client.invalidateQueries({ queryKey: ['s3/recent-files', wsId] }),
          client.invalidateQueries({ queryKey: ['drive', wsId] }),
          client.invalidateQueries({ queryKey: ['storage/accounts/quota', request.account] }),
        ])
      },
    }),
} as const
