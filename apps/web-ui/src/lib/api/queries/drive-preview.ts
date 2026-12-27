import { queryOptions } from '@tanstack/react-query'

import { previewFile } from '../services/drive-preview'

export function previewQuery(wsId: string, account: string, key: string) {
  return queryOptions({
    queryKey: ['drive-preview', wsId, account, key],
    queryFn: ({ signal }) => previewFile(wsId, account, key, signal),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  })
}
