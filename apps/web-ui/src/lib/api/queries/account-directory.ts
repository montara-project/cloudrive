import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import type { Preferences } from '../models/account-directory'

import { services } from '../services'

export function useDirectoryPreferences(ws: string, user: string) {
  const client = useQueryClient()
  const queryKey = ['account-directory', ws, user]
  const preferences = useQuery({
    queryKey,
    queryFn: () => services.storageAccount.directory(ws),
    retry: false,
    staleTime: 0,
    gcTime: 0,
  })
  const update = useMutation({
    mutationFn: (value: Preferences) => services.storageAccount.saveDirectory(ws, value),
    onSuccess: async (data) => {
      await client.cancelQueries({ queryKey })
      client.setQueryData(queryKey, data)
    },
    onError: () => void client.invalidateQueries({ queryKey }),
  })
  return { preferences, update }
}
