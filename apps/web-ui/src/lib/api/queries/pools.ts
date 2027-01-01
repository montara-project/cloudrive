import {
  infiniteQueryOptions,
  queryOptions,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query'

import type {
  CreatePoolDto,
  CreatePoolFolderDto,
  MovePoolFileDto,
  RenamePoolFileDto,
  TrashPoolFileDto,
  UpdatePoolDto,
} from '../dtos/pools'
import type { Pool, PoolFileSort } from '../models/pools'

import { poolServices } from '../services/pools'

const PAGE = 50
const SUGGESTIONS_STALE_MS = 5 * 60 * 1000
export const poolKey = (wsId: string, id?: string) =>
  id ? (['pools', wsId, id] as const) : (['pools', wsId] as const)
export const poolSuggestionsKey = (wsId: string) => ['pool-suggestions', wsId] as const
export const poolContentsKey = (wsId: string) => [...poolKey(wsId), 'contents'] as const
export const poolDisabledKey = (wsId: string) => [...poolKey(wsId), 'disabled'] as const

// Access can be revoked at any time, so pool data is refetched on every visit
// and never kept after the view closes.
const live = { retry: false, staleTime: 0, gcTime: 0 } as const

export const poolQueries = {
  locations: (wsId: string) =>
    queryOptions({
      ...live,
      refetchOnWindowFocus: false,
      queryKey: [...poolKey(wsId), 'locations'],
      queryFn: ({ signal }) => poolServices.locations(wsId, signal),
    }),
  list: (wsId: string) =>
    queryOptions({
      ...live,
      queryKey: [...poolKey(wsId), 'list'],
      queryFn: ({ signal }) => poolServices.list(wsId, signal),
    }),
  disabled: (wsId: string) =>
    queryOptions({
      ...live,
      refetchOnWindowFocus: false,
      enabled: !!wsId,
      queryKey: poolDisabledKey(wsId),
      queryFn: ({ signal }) => poolServices.disabled(wsId, signal),
    }),
  get: (wsId: string, id: string) =>
    queryOptions({
      ...live,
      queryKey: [...poolKey(wsId, id), 'detail'],
      queryFn: ({ signal }) => poolServices.get(wsId, id, signal),
    }),
  files: (wsId: string, id: string, folder?: string, sort: PoolFileSort = 'name') =>
    infiniteQueryOptions({
      ...live,
      refetchOnWindowFocus: false,
      queryKey: [...poolKey(wsId, id), 'files', folder, sort],
      initialPageParam: 0,
      queryFn: ({ pageParam, signal }) =>
        poolServices.files(
          wsId,
          id,
          { folder_id: folder, sort, offset: pageParam, limit: PAGE },
          signal
        ),
      getNextPageParam: ({ metadata, data }) => {
        const next = metadata.offset + data.length
        return data.length && next < metadata.total ? next : undefined
      },
    }),
  distribution: (wsId: string, id: string, folderId: string, enabled = true) =>
    queryOptions({
      ...live,
      refetchOnWindowFocus: false,
      enabled: !!wsId && !!id && !!folderId && enabled,
      queryKey: [...poolKey(wsId, id), 'distribution', folderId],
      queryFn: ({ signal }) => poolServices.distribution(wsId, id, folderId, signal),
    }),
  preview: (wsId: string, id: string, fileId: string, folderId: string, limit: number) =>
    queryOptions({
      retry: false,
      gcTime: 0,
      refetchOnWindowFocus: false,
      queryKey: [...poolKey(wsId, id), 'preview', fileId, folderId, limit],
      queryFn: ({ signal }) => poolServices.previewFile(wsId, id, fileId, folderId, limit, signal),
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
    void client.invalidateQueries({ queryKey: poolDisabledKey(wsId) })
    void client.invalidateQueries({ queryKey: [...poolKey(wsId, pool.id), 'history'] })
    void client.invalidateQueries({ queryKey: [...poolKey(wsId, pool.id), 'files'] })
    void client.invalidateQueries({ queryKey: [...poolKey(wsId, pool.id), 'distribution'] })
  }
  return {
    create: useMutation({
      retry: false,
      mutationFn: (body: CreatePoolDto) => poolServices.create(wsId, body),
      onSuccess: saved,
    }),
    update: useMutation({
      retry: false,
      mutationFn: (body: UpdatePoolDto) => poolServices.update(wsId, id, body),
      onSuccess: saved,
    }),
    share: useMutation({
      retry: false,
      mutationFn: (accountId: string) => poolServices.share(wsId, id, accountId),
      onSuccess: saved,
    }),
    refresh: useMutation({
      retry: false,
      mutationFn: () => poolServices.refresh(wsId, id),
      onSuccess: saved,
    }),
    remove: useMutation({
      retry: false,
      mutationFn: () => poolServices.delete(wsId, id),
      onSuccess: () => {
        client.removeQueries({ queryKey: poolSuggestionsKey(wsId) })
        void client.invalidateQueries({ queryKey: poolDisabledKey(wsId) })
        return client.invalidateQueries({ queryKey: poolQueries.list(wsId).queryKey })
      },
    }),
  }
}

export function usePoolFileMutations(wsId: string, poolId: string) {
  const client = useQueryClient()
  const invalidate = () => {
    void client.invalidateQueries({ queryKey: poolContentsKey(wsId) })
    void client.invalidateQueries({ queryKey: [...poolKey(wsId, poolId), 'files'] })
    void client.invalidateQueries({ queryKey: [...poolKey(wsId, poolId), 'distribution'] })
    void client.invalidateQueries({ queryKey: [...poolKey(wsId, poolId), 'history'] })
  }
  return {
    refresh: invalidate,
    createFolder: useMutation({
      retry: false,
      mutationFn: (body: CreatePoolFolderDto) => poolServices.createFolder(wsId, poolId, body),
      onSuccess: invalidate,
    }),
    renameFile: useMutation({
      retry: false,
      mutationFn: ({ fileId, body }: { fileId: string; body: RenamePoolFileDto }) =>
        poolServices.renameFile(wsId, poolId, fileId, body),
      onSuccess: invalidate,
    }),
    moveFile: useMutation({
      retry: false,
      mutationFn: ({ fileId, body }: { fileId: string; body: MovePoolFileDto }) =>
        poolServices.moveFile(wsId, poolId, fileId, body),
      onSuccess: invalidate,
    }),
    trashFile: useMutation({
      retry: false,
      mutationFn: ({ fileId, body }: { fileId: string; body: TrashPoolFileDto }) =>
        poolServices.trashFile(wsId, poolId, fileId, body),
      onSuccess: invalidate,
    }),
  }
}
