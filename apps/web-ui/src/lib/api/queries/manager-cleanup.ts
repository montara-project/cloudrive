import {
  infiniteQueryOptions,
  queryOptions,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query'

import type { CleanupFilters, CleanupListCategory } from '../dtos/manager-cleanup'

import { managerCleanup } from '../services/manager-cleanup'
import { managerLive } from '../services/manager-http'
import { poolContentsKey, poolDisabledKey, poolSuggestionsKey } from './pools'

export const cleanupKey = (ws: string, ...rest: unknown[]) => ['manager', ws, 'cleanup', ...rest]

export const cleanupQueries = {
  pools: (ws: string) =>
    queryOptions({
      ...managerLive,
      queryKey: poolContentsKey(ws),
      queryFn: ({ signal }) => managerCleanup.pools(ws, signal),
    }),
  summary: (ws: string, filters: CleanupFilters) =>
    queryOptions({
      ...managerLive,
      queryKey: cleanupKey(ws, 'summary', filters),
      queryFn: ({ signal }) => managerCleanup.summary(ws, filters, signal),
    }),
  items: (ws: string, category: CleanupListCategory, filters: CleanupFilters) =>
    infiniteQueryOptions({
      ...managerLive,
      queryKey: cleanupKey(ws, 'items', category, filters),
      initialPageParam: '',
      queryFn: ({ pageParam, signal }) =>
        managerCleanup.items(ws, category, filters, pageParam, signal),
      getNextPageParam: (page) => page.metadata.next_cursor || undefined,
    }),
  duplicates: (ws: string, account: string) =>
    infiniteQueryOptions({
      ...managerLive,
      queryKey: cleanupKey(ws, 'duplicates', account),
      initialPageParam: '',
      queryFn: ({ pageParam, signal }) => managerCleanup.duplicates(ws, account, pageParam, signal),
      getNextPageParam: (page) => page.metadata.next_cursor || undefined,
    }),
  folders: (ws: string, account: string, parent: string) =>
    queryOptions({
      ...managerLive,
      enabled: !!account,
      queryKey: cleanupKey(ws, 'folders', account, parent),
      queryFn: ({ signal }) => managerCleanup.folders(ws, account, parent, signal),
    }),
}

export function useUnhideFolder(ws: string) {
  const client = useQueryClient()
  return useMutation({
    retry: false,
    mutationFn: (folder: string) => managerCleanup.unhide(ws, folder),
    onSuccess: () =>
      Promise.all(
        [poolDisabledKey(ws), poolSuggestionsKey(ws), cleanupKey(ws)].map((queryKey) =>
          client.invalidateQueries({ queryKey })
        )
      ),
  })
}
