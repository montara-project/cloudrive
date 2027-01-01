import {
  infiniteQueryOptions,
  mutationOptions,
  queryOptions,
  type QueryClient,
} from '@tanstack/react-query'

import { tools704, type Job704, type ToolFile, type Page704 } from '../services/tools704'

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
    item: (params: { id: string; trashed?: string }) =>
      queryOptions({
        queryKey: [...key, 'item', params],
        queryFn: ({ signal }) => api.get<ToolFile>('item', params, signal),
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
    status: (job: string) =>
      queryOptions({
        queryKey: ['restore704', ws, account, job],
        enabled: !!job,
        retry: false,
        queryFn: ({ signal }) => api.get<Job704>('status', { job }, signal),
        refetchInterval: (query) =>
          ['done', 'failed', 'canceled'].includes(query.state.data?.state ?? '') ||
          query.state.error
            ? false
            : 1200,
      }),
    cancel: () => mutationOptions({ mutationFn: api.cancel, retry: false }),
    restore: (file: string) =>
      mutationOptions({
        mutationFn: api.restore,
        retry: false,
        onSuccess: (job, _, __, { client }) => {
          client.setQueryData(['restore704', ws, account, file, 'active'], job.job)
        },
      }),
    active: (file: string) =>
      queryOptions({
        queryKey: ['restore704', ws, account, file, 'active'],
        queryFn: () => '',
        enabled: false,
        gcTime: Infinity,
      }),
  }
}
