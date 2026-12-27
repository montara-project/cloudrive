import {
  infiniteQueryOptions,
  mutationOptions,
  queryOptions,
  type QueryClient,
} from '@tanstack/react-query'

import { tools704, type ToolFile, type Page704 } from '../services/tools704'

export function invalidate704(client: QueryClient, ws: string) {
  for (const scope of ['drive', 's3/recent-files']) {
    void client.invalidateQueries({ queryKey: [scope, ws] })
  }
}
export function queries704(ws: string, account: string) {
  const api = tools704(ws, account)
  const key = ['drive', ws, 'tools', account]
  return {
    changes: () =>
      queryOptions({
        queryKey: ['tools704-sync', ws, account],
        queryFn: ({ signal }) => api.get<{ generation: string }>('changes', {}, signal),
        staleTime: 45000,
        retry: false,
      }),
    item: (id: string) =>
      queryOptions({
        queryKey: [...key, 'item', id],
        queryFn: ({ signal }) => api.get<ToolFile>('item', { id }, signal),
        retry: false,
      }),
    pages: (
      op: 'activity' | 'revisions' | 'search',
      params: Record<string, string>,
      enabled = true
    ) =>
      infiniteQueryOptions({
        queryKey: [...key, op, params],
        enabled,
        initialPageParam: '',
        queryFn: ({ pageParam, signal }) =>
          api.get<Page704>(op, { ...params, token: pageParam }, signal),
        getNextPageParam: (page, _, __, tokens) =>
          page.nextPageToken && !tokens.includes(page.nextPageToken)
            ? page.nextPageToken
            : undefined,
        retry: false,
      }),
    download: (id: string) =>
      mutationOptions({ mutationFn: (format: string) => api.download(id, format), retry: false }),
    restore: () =>
      mutationOptions({
        mutationFn: api.restore,
        retry: false,
        onSettled: (_, __, ___, ____, { client }) => invalidate704(client, ws),
      }),
  }
}
