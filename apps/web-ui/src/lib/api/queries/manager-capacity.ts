import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query'

import type { CapacityLimitsBody } from '../dtos/manager-capacity'

import { managerCapacity } from '../services/manager-capacity'
import { managerLive } from '../services/manager-http'

const key = (ws: string, ...rest: unknown[]) => ['manager', ws, 'capacity', ...rest]

export const capacityQueries = {
  overview: (ws: string) =>
    queryOptions({
      ...managerLive,
      queryKey: key(ws, 'overview'),
      queryFn: ({ signal }) => managerCapacity.overview(ws, signal),
    }),
  history: (ws: string, account: string, days: number) =>
    queryOptions({
      ...managerLive,
      queryKey: key(ws, 'history', account, days),
      queryFn: ({ signal }) => managerCapacity.history(ws, account, days, signal),
    }),
}

export function useCapacityMutations(ws: string) {
  const client = useQueryClient()
  return {
    refresh: useMutation({
      retry: false,
      mutationFn: (accounts: string[]) => managerCapacity.refresh(ws, accounts),
      onSuccess: (data) => {
        client.setQueryData(capacityQueries.overview(ws).queryKey, data)
        void client.invalidateQueries({ queryKey: key(ws, 'history') })
      },
    }),
    save: useMutation({
      retry: false,
      mutationFn: ({ account, body }: { account: string; body: CapacityLimitsBody }) =>
        managerCapacity.save(ws, account, body),
      onSettled: () => client.invalidateQueries({ queryKey: key(ws) }),
    }),
  }
}
