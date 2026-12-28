import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'

import type { SyncAccount } from '@/hooks/use-sync-monitor'

import { sessionQuery } from '@/hooks/use-session'

import {
  controlSync,
  indexStorage,
  measureIndexStorage,
  syncHistory,
  type SyncControl,
} from '../services/sync'

const historyKey = (wsId: string) => ['sync-history', wsId] as const

export function useSyncHistory(
  wsId: string,
  account: string | null,
  page: number,
  accounts: SyncAccount[]
) {
  const userId = useQuery({ ...sessionQuery(), enabled: false }).data?.user.id
  const history = useQuery({
    enabled: !!userId,
    queryKey: [...historyKey(wsId), userId, account, page],
    queryFn: ({ signal }) => syncHistory(wsId, account, page, signal),
    retry: false,
    gcTime: 0,
  })
  const previous = useRef<SyncAccount[]>(accounts)
  const { refetch } = history
  useEffect(() => {
    const before = new Map(previous.current.map((a) => [a.account_id, a.status]))
    previous.current = accounts
    const completed = accounts.some(
      ({ account_id, status }) =>
        (!account || account === account_id) &&
        before.has(account_id) &&
        before.get(account_id) !== status &&
        (status === 'indexed' || status === 'failed' || status === 'warning')
    )
    if (completed) void refetch()
  }, [accounts, account, refetch])
  return history
}

export function useSyncControl(wsId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (command: SyncControl) => controlSync(wsId, command),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: historyKey(wsId) })
    },
  })
}

export function useIndexStorage(wsId: string) {
  const client = useQueryClient()
  const userId = useQuery({ ...sessionQuery(), enabled: false }).data?.user.id
  const queryKey = ['index-storage', wsId, userId]
  const storage = useQuery({
    enabled: !!userId,
    queryKey,
    queryFn: ({ signal }) => indexStorage(wsId, signal),
    retry: false,
    gcTime: 0,
  })
  const measure = useMutation({
    mutationFn: () => measureIndexStorage(wsId),
    onSuccess: async (samples) => {
      // An older read still in flight must not replace the new measurement.
      await client.cancelQueries({ queryKey })
      client.setQueryData(queryKey, samples)
    },
  })
  return { storage, measure }
}
