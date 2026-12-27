import { infiniteQueryOptions, mutationOptions, queryOptions } from '@tanstack/react-query'

import type { DriveAction, MetadataView, StarRequest, DriveEntry } from '../services/types/s3'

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
  star: (wsId: string) =>
    mutationOptions({
      mutationFn: (request: StarRequest) => services.s3.drive.star(wsId, request),
      onSuccess: (_, __, ___, { client }) =>
        Promise.all([
          client.invalidateQueries({ queryKey: ['drive', wsId] }),
          client.invalidateQueries({ queryKey: ['s3/recent-files', wsId] }),
        ]),
    }),
  pinned: (wsId: string, account: string) =>
    queryOptions({
      queryKey: ['drive', wsId, 'pinned', account],
      queryFn: async ({ signal }) => {
        const folders: DriveEntry[] = []
        let token = ''
        const seen = new Set<string>()
        let partial = false
        do {
          if (seen.has(token)) throw new Error('Repeated Google cursor')
          seen.add(token)
          const { data: page } = await services.s3.drive.metadata(
            wsId,
            { account, view: 'starred-folders', term: '', token },
            signal
          )
          folders.push(...page.data.filter((entry) => !entry.unlinked))
          partial ||= !!page.metadata.partial
          token = String(page.metadata.next_token ?? '')
        } while (token && folders.length < 8 && seen.size < 5)
        return { folders, more: !!token, partial }
      },
      staleTime: 60_000,
      retry: false,
    }),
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
