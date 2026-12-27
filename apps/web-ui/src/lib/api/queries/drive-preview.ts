import { queryOptions } from '@tanstack/react-query'

import { previewFile } from '../services/drive-preview'

export function previewQuery(
  wsId: string,
  account: string,
  key: string,
  id: string,
  limit: number,
  thumbnail = false,
  readPath?: string
) {
  return queryOptions({
    queryKey: ['drive-preview', wsId, account, key, id, limit, thumbnail, readPath],
    queryFn: ({ signal }) =>
      previewFile(wsId, account, key, signal, id, limit, thumbnail, readPath),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  })
}
