import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query'

import type { CreateUploadLinkDto } from '../dtos/link-guards'

import { uploadLinks } from '../services/upload-links'
import { poolKey } from './pools'

export const uploadLinksQuery = (ws: string, pool: string) =>
  queryOptions({
    queryKey: [...poolKey(ws, pool), 'upload-links'],
    retry: false,
    gcTime: 0,
    queryFn: ({ signal }) => uploadLinks.list(ws, pool, signal),
  })

export function useUploadLinkMutations(ws: string, pool: string) {
  const client = useQueryClient()
  const onSuccess = () =>
    client.invalidateQueries({ queryKey: uploadLinksQuery(ws, pool).queryKey })
  return {
    create: useMutation({
      retry: false,
      mutationFn: (body: CreateUploadLinkDto) => uploadLinks.create(ws, pool, body),
      onSuccess,
    }),
    revoke: useMutation({
      retry: false,
      mutationFn: (id: string) => uploadLinks.revoke(ws, pool, id),
      onSuccess,
    }),
  }
}
