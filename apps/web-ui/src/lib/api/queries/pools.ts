import {
  infiniteQueryOptions,
  queryOptions,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query'

import type { CreatePoolDto, UpdatePoolDto } from '../dtos/pools'
import type { Pool } from '../models/pools'

import { poolServices } from '../services/pools'

const PAGE = 50
const SUGGESTIONS_STALE_MS = 5 * 60 * 1000
export const poolKey = (wsId: string, id?: string) =>
  id ? (['pools', wsId, id] as const) : (['pools', wsId] as const)
export const poolSuggestionsKey = (wsId: string) => ['pool-suggestions', wsId] as const

// Access can be revoked at any time, so pool data is refetched on every visit
// and never kept after the view closes.
const live = { retry: false, staleTime: 0, gcTime: 0 } as const

export const poolQueries = {
  list: (wsId: string) =>
    queryOptions({
      ...live,
      queryKey: [...poolKey(wsId), 'list'],
      queryFn: ({ signal }) => poolServices.list(wsId, signal),
    }),
  get: (wsId: string, id: string) =>
    queryOptions({
      ...live,
      queryKey: [...poolKey(wsId, id), 'detail'],
      queryFn: ({ signal }) => poolServices.get(wsId, id, signal),
    }),
  files: (wsId: string, id: string, folder?: string) =>
    infiniteQueryOptions({
      ...live,
      refetchOnWindowFocus: false,
      queryKey: [...poolKey(wsId, id), 'files', folder],
      initialPageParam: 0,
      queryFn: ({ pageParam, signal }) =>
        poolServices.files(wsId, id, { folder_id: folder, offset: pageParam, limit: PAGE }, signal),
      getNextPageParam: ({ metadata, data }) => {
        const next = metadata.offset + data.length
        return data.length && next < metadata.total ? next : undefined
      },
    }),
  history: (wsId: string, id: string | undefined, page: number) =>
    queryOptions({
      ...live,
      queryKey: [...poolKey(wsId, id), 'history', page],
      queryFn: ({ signal }) => poolServices.history(wsId, id, page, signal),
    }),
  folders: (wsId: string, account: string) =>
    infiniteQueryOptions({
      ...live,
      refetchOnWindowFocus: false,
      enabled: !!account,
      queryKey: ['pool-folders', wsId, account],
      initialPageParam: '',
      queryFn: ({ pageParam, signal }) => poolServices.folders(wsId, account, pageParam, signal),
      getNextPageParam: (page) => page.metadata.next_page_token || undefined,
    }),
  discover: (wsId: string, folder: string) =>
    queryOptions({
      ...live,
      refetchOnWindowFocus: false,
      enabled: !!folder,
      queryKey: ['pool-discover', wsId, folder],
      queryFn: ({ signal }) => poolServices.discover(wsId, folder, signal),
    }),
  suggestions: (wsId: string, userId: string) =>
    queryOptions({
      retry: false,
      staleTime: SUGGESTIONS_STALE_MS,
      gcTime: SUGGESTIONS_STALE_MS * 2,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      refetchInterval: false as const,
      enabled: !!wsId && !!userId,
      queryKey: [...poolSuggestionsKey(wsId), userId],
      queryFn: ({ signal }) => poolServices.suggestions(wsId, signal),
    }),
}

export function usePoolMutations(wsId: string, id = '') {
  const client = useQueryClient()
  const saved = (pool: Pool) => {
    client.setQueryData(poolQueries.get(wsId, pool.id).queryKey, pool)
    void client.invalidateQueries({ queryKey: poolQueries.list(wsId).queryKey })
    void client.invalidateQueries({ queryKey: [...poolKey(wsId, pool.id), 'history'] })
    void client.invalidateQueries({ queryKey: [...poolKey(wsId, pool.id), 'files'] })
  }
  return {
    create: useMutation({
      mutationFn: (body: CreatePoolDto) => poolServices.create(wsId, body),
      onSuccess: saved,
    }),
    update: useMutation({
      mutationFn: (body: UpdatePoolDto) => poolServices.update(wsId, id, body),
      onSuccess: saved,
    }),
    refresh: useMutation({
      mutationFn: () => poolServices.refresh(wsId, id),
      onSuccess: saved,
    }),
    remove: useMutation({
      mutationFn: () => poolServices.delete(wsId, id),
      onSuccess: () => {
        client.removeQueries({ queryKey: poolSuggestionsKey(wsId) })
        return client.invalidateQueries({ queryKey: poolQueries.list(wsId).queryKey })
      },
    }),
  }
}
