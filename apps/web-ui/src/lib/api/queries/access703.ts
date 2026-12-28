import { infiniteQueryOptions, mutationOptions, queryOptions } from '@tanstack/react-query'

import type { Change703, Scope703 } from '../dtos/access703'

import { access703 } from '../services/access703'

const key = ({ wsId, account }: Scope703) => ['drive', wsId, 'access703', account]
export const accessQueries703 = {
  item: (scope: Scope703, id: string) =>
    queryOptions({
      queryKey: [...key(scope), 'item', id],
      queryFn: () => access703.item(scope, id),
      gcTime: 0,
      retry: false,
      refetchOnMount: 'always',
    }),
  list: (scope: Scope703, id = '') =>
    infiniteQueryOptions({
      queryKey: [...key(scope), 'list', id],
      queryFn: ({ pageParam }) => access703.list(scope, id, pageParam),
      initialPageParam: '',
      getNextPageParam: (last, _, __, pages) =>
        last.nextPageToken && !pages.includes(last.nextPageToken) ? last.nextPageToken : undefined,
      retry: false,
    }),
  change: (scope: Scope703) =>
    mutationOptions({
      mutationFn: (r: Change703) => access703.change(scope, r),
      retry: false,
      gcTime: 0,
      onSettled: async (_, __, ___, ____, { client }) => {
        await Promise.all([
          client.invalidateQueries({ queryKey: ['drive', scope.wsId] }),
          client.invalidateQueries({ queryKey: ['s3/recent-files', scope.wsId] }),
        ])
      },
    }),
}
