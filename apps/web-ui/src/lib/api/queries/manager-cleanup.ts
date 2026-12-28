import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query'

import type { CleanupFilters, CleanupListCategory } from '../dtos/manager-cleanup'

import { managerCleanup } from '../services/manager-cleanup'
import { managerLive } from '../services/manager-http'

export const cleanupKey = (ws: string, ...rest: unknown[]) => ['manager', ws, 'cleanup', ...rest]

export const cleanupQueries = {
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
