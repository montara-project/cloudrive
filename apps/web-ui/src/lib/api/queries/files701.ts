import { infiniteQueryOptions, mutationOptions } from '@tanstack/react-query'

import { children701, change701, type Change701 } from '../services/files701'

export const childrenQuery701 = (ws: string, account: string, id: string, prefix: string) =>
  infiniteQueryOptions({
    queryKey: ['drive', ws, 'children', account, id, prefix],
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) => children701(ws, account, id, prefix, pageParam, signal),
    getNextPageParam: ({ metadata }, _, __, tokens) =>
      metadata.next_token && !tokens.includes(metadata.next_token)
        ? metadata.next_token
        : undefined,
    retry: false,
  })
export const changeQuery701 = (ws: string) =>
  mutationOptions({
    mutationFn: ({ account, body }: { account: string; body: Change701 }) =>
      change701(ws, account, body),
    retry: false,
  })
