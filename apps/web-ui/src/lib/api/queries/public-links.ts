import { mutationOptions, queryOptions } from '@tanstack/react-query'

import { getQueryClient } from '@/lib/providers/query-client'

import type { PublicLink } from '../models/public-link'

import { publicLinks } from '../services/public-links'

export const publicLinksKey = (ws: string) => ['public-links', ws]
export const activeLinks = (ws: string) =>
  queryOptions({
    queryKey: publicLinksKey(ws),
    enabled: !!ws,
    refetchInterval: 60000,
    queryFn: async () =>
      (await publicLinks.list(ws)).data.data.sort(
        (a, b) => Date.parse(a.expires_at) - Date.parse(b.expires_at)
      ),
  })
export const revokeLink = (ws: string) =>
  mutationOptions({
    mutationFn: (link: PublicLink) => publicLinks.revoke(ws, link.id),
    onSuccess: (_, link) => {
      const client = getQueryClient()
      const queryKey = publicLinksKey(ws)
      client.setQueryData<PublicLink[]>(queryKey, (old) =>
        old?.filter((item) => item.id !== link.id)
      )
      void client.invalidateQueries({ queryKey })
    },
  })
