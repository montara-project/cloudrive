import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { sessionQuery } from '@/hooks/use-session'

import { controlSync, syncHistory, type SyncControl } from '../services/sync'

const historyKey = (wsId: string) => ['sync-history', wsId] as const

export function useSyncHistory(wsId: string, account: string | null, page: number) {
  const userId = useQuery({ ...sessionQuery(), enabled: false }).data?.user.id
  return useQuery({
    enabled: !!userId,
    queryKey: [...historyKey(wsId), userId, account, page],
    queryFn: ({ signal }) => syncHistory(wsId, account, page, signal),
    retry: false,
    gcTime: 0,
  })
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
