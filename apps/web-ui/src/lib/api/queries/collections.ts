import {
  infiniteQueryOptions,
  queryOptions,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query'

import type { NewCollectionItem } from '../models/collection'

import { collectionServices } from '../services/collections'

const key = (ws: string) => ['collections', ws]

export const collectionQueries = {
  list: (ws: string) =>
    queryOptions({
      queryKey: [...key(ws), 'list'],
      enabled: !!ws,
      queryFn: ({ signal }) => collectionServices.list(ws, signal),
    }),
  items: (ws: string, id: string) =>
    infiniteQueryOptions({
      queryKey: [...key(ws), 'items', id],
      enabled: !!ws && !!id,
      initialPageParam: 0,
      queryFn: ({ pageParam, signal }) => collectionServices.items(ws, id, pageParam, signal),
      getNextPageParam: ({ data, metadata }) => {
        const next = metadata.offset + data.length
        return data.length > 0 && next < metadata.total ? next : undefined
      },
    }),
}

export function useCollectionMutations(ws: string) {
  const client = useQueryClient()
  const onSuccess = () => client.invalidateQueries({ queryKey: key(ws) })
  return {
    create: useMutation({
      mutationFn: (name: string) => collectionServices.create(ws, name),
      onSuccess,
    }),
    rename: useMutation({
      mutationFn: ({ id, name }: { id: string; name: string }) =>
        collectionServices.rename(ws, id, name),
      onSuccess,
    }),
    remove: useMutation({
      mutationFn: (id: string) => collectionServices.delete(ws, id),
      onSuccess,
    }),
    addItem: useMutation({
      mutationFn: ({ id, item }: { id: string; item: NewCollectionItem }) =>
        collectionServices.add(ws, id, item),
      onSuccess,
    }),
    removeItem: useMutation({
      mutationFn: ({ id, item }: { id: string; item: string }) =>
        collectionServices.remove(ws, id, item),
      onSuccess,
    }),
  }
}
