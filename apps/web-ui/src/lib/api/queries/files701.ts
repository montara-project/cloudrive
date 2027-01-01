import type { QueryClient } from '@tanstack/react-query'

import { infiniteQueryOptions, mutationOptions } from '@tanstack/react-query'

import type { DriveEntry } from '../services/types/s3'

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

export function fileChange(
  file: DriveEntry,
  action: Change701['action'],
  folder?: { id: string; prefix: string },
  name?: string
) {
  return {
    account: file.account_id,
    body: {
      action,
      id: file.id,
      key: (file.prefix ?? '') + file.name,
      parent_id: file.parent_id,
      name,
      folder_id: folder?.id,
      destination: folder?.prefix.replace(/\/$/, ''),
      confirm: ['move', 'delete', 'trash'].includes(action) ? file.id : undefined,
    },
  }
}

export function refreshFiles(client: QueryClient, ws: string, entries: DriveEntry[]) {
  for (const queryKey of [
    ['drive', ws],
    ['s3/recent-files', ws],
    ...[...new Set(entries.map((e) => e.account_id))].map((id) => ['storage/accounts/quota', id]),
  ])
    void client.invalidateQueries({ queryKey })
}
