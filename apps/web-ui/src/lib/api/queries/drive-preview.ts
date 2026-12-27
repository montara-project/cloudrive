import { queryOptions } from '@tanstack/react-query'

import { previewFile } from '../services/drive-preview'

export function previewQuery(wsId: string, account: string, key: string, id?: string) {
  return queryOptions({
    queryKey: ['drive-preview', wsId, account, key, id],
    queryFn: ({ signal }) => previewFile(wsId, account, key, signal, id),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  })
}
