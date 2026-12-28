import {
  infiniteQueryOptions,
  queryOptions,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query'

import type { BalancePolicyBody, OwnershipRequest } from '../dtos/manager-balance'

import { managerBalance } from '../services/manager-balance'
import { managerLive } from '../services/manager-http'

const PAGE = 20
const key = (ws: string, ...rest: unknown[]) => ['manager', ws, 'balance', ...rest]
const nextBefore = (page: { id: string }[]) =>
  page.length === PAGE ? page[page.length - 1].id : undefined
const working = ['requesting', 'accepting', 'canceling']

export const balanceQueries = {
  policies: (ws: string) =>
    queryOptions({
      ...managerLive,
      queryKey: key(ws, 'policies'),
      queryFn: ({ signal }) => managerBalance.policies(ws, signal),
    }),
  proposals: (ws: string) =>
    infiniteQueryOptions({
      ...managerLive,
      queryKey: key(ws, 'proposals'),
      initialPageParam: '',
      queryFn: ({ pageParam, signal }) => managerBalance.proposals(ws, pageParam, PAGE, signal),
      getNextPageParam: nextBefore,
    }),
  proposal: (ws: string, id: string) =>
    queryOptions({
      ...managerLive,
      queryKey: key(ws, 'proposal', id),
      queryFn: ({ signal }) => managerBalance.proposal(ws, id, signal),
      refetchInterval: ({ state }) =>
        state.data?.items?.some((item) => item.state === 'submitting') ? 3000 : false,
    }),
  ownership: (ws: string) =>
    infiniteQueryOptions({
      ...managerLive,
      queryKey: key(ws, 'ownership'),
      initialPageParam: '',
      queryFn: ({ pageParam, signal }) => managerBalance.ownership(ws, pageParam, PAGE, signal),
      getNextPageParam: nextBefore,
      refetchInterval: ({ state }) =>
        state.data?.pages.flat().some((item) => working.includes(item.state)) ? 5000 : false,
    }),
  ownershipPreview: (ws: string, body: OwnershipRequest) =>
    queryOptions({
      ...managerLive,
      // Outside the balance scope, so sending a request does not repeat its preview.
      queryKey: ['manager', ws, 'ownership-preview', body],
      queryFn: ({ signal }) => managerBalance.previewOwnership(ws, body, signal),
    }),
}

export function useBalanceMutations(ws: string) {
  const client = useQueryClient()
  // A lost response can still have changed something, so refetch after failures too.
  const options = {
    retry: false,
    onSettled: () => client.invalidateQueries({ queryKey: key(ws) }),
  } as const
  return {
    savePolicy: useMutation({
      ...options,
      mutationFn: ({ account, body }: { account: string; body: BalancePolicyBody }) =>
        managerBalance.savePolicy(ws, account, body),
    }),
    propose: useMutation({
      ...options,
      mutationFn: (account: string) => managerBalance.propose(ws, account),
    }),
    approve: useMutation({
      ...options,
      mutationFn: ({ id, items }: { id: string; items: string[] }) =>
        managerBalance.approve(ws, id, items),
    }),
    dismiss: useMutation({
      ...options,
      mutationFn: (id: string) => managerBalance.dismiss(ws, id),
    }),
    requestOwnership: useMutation({
      ...options,
      mutationFn: (body: OwnershipRequest) => managerBalance.requestOwnership(ws, body),
    }),
    checkOwnership: useMutation({
      ...options,
      mutationFn: (id: string) => managerBalance.checkOwnership(ws, id),
    }),
    acceptOwnership: useMutation({
      ...options,
      mutationFn: (id: string) => managerBalance.acceptOwnership(ws, id),
    }),
    cancelOwnership: useMutation({
      ...options,
      mutationFn: (id: string) => managerBalance.cancelOwnership(ws, id),
    }),
  }
}
