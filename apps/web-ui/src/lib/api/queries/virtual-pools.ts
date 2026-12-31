import {
  infiniteQueryOptions,
  queryOptions,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query'

import type { VirtualPoolInput } from '../dtos/virtual-pools'

import { virtualPoolServices } from '../services/virtual-pools'
import { virtualPreviewServices } from '../services/virtual-preview'

export const virtualPoolKey = (ws: string, id?: string) =>
  id ? (['virtual-pools', ws, id] as const) : (['virtual-pools', ws] as const)

// Same rule as the shared pools: access can be revoked at any time.
const live = { retry: false, staleTime: 0, gcTime: 0 } as const

export const virtualPoolQueries = {
  list: (ws: string) =>
    queryOptions({
      ...live,
      enabled: !!ws,
      refetchOnWindowFocus: false,
      queryKey: [...virtualPoolKey(ws), 'list'],
      queryFn: ({ signal }) => virtualPoolServices.list(ws, signal),
    }),
  get: (ws: string, id: string) =>
    queryOptions({
      ...live,
      queryKey: [...virtualPoolKey(ws, id), 'detail'],
      queryFn: ({ signal }) => virtualPoolServices.get(ws, id, signal),
    }),
  files: (ws: string, id: string, prefix: string) =>
    infiniteQueryOptions({
      ...live,
      refetchOnWindowFocus: false,
      queryKey: [...virtualPoolKey(ws, id), 'files', prefix],
      initialPageParam: '',
      queryFn: ({ pageParam, signal }) =>
        virtualPoolServices.files(ws, id, prefix, pageParam, signal),
      getNextPageParam: ({ metadata }) => metadata.next_cursor || undefined,
    }),
  preview: (ws: string, id: string, key: string, limit: number) =>
    queryOptions({
      ...live,
      refetchOnWindowFocus: false,
      queryKey: [...virtualPoolKey(ws, id), 'preview', key, limit],
      queryFn: ({ signal }) => virtualPreviewServices.previewFile(ws, id, key, limit, signal),
    }),
}

export function useVirtualPoolMutations(ws: string) {
  const client = useQueryClient()
  // Usage in the list changes with every file, so one refresh covers all of it.
  const refresh = () => client.invalidateQueries({ queryKey: virtualPoolKey(ws) })
  return {
    save: useMutation({
      retry: false,
      mutationFn: ({ id, body }: { id?: string; body: VirtualPoolInput }) =>
        id ? virtualPoolServices.update(ws, id, body) : virtualPoolServices.create(ws, body),
      onSuccess: () => void refresh(),
    }),
    remove: useMutation({
      retry: false,
      mutationFn: (id: string) => virtualPoolServices.remove(ws, id),
      onSuccess: (_, id) => {
        client.removeQueries({ queryKey: virtualPoolKey(ws, id) })
        void refresh()
      },
    }),
    removeFile: useMutation({
      retry: false,
      mutationFn: ({ id, key }: { id: string; key: string }) =>
        virtualPoolServices.removeFile(ws, id, key),
      // A lost reply may still have deleted the file, so read the folder again either way.
      onSettled: () => void refresh(),
    }),
  }
}
