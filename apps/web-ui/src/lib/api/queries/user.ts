import { mutationOptions } from '@tanstack/react-query'

import { SESSION_QUERY_KEY, sessionQuery } from '@/hooks/use-session'
import { setStoredUser } from '@/lib/auth/token-storage'
import { getQueryClient } from '@/lib/providers/query-client'

import type { UpdateProfileDto } from '../dtos/user/schema'

import { services } from '../services'

export const USER_QUERY_KEY = ['user'] as const

/**
 * Profile read reuses the session query (`['session']` → GET /v1/me): one
 * probe serves the gates, the sidebar account menu and this settings panel
 * instead of a second copy of the same row.
 */

const updateMe = () =>
  mutationOptions({
    mutationFn: async (reqBody: UpdateProfileDto) => {
      const res = await services.user.updateMe(reqBody)
      return res.data.data
    },
    onSuccess: (user) => {
      const qc = getQueryClient()
      // The session cache is the profile source — write the refreshed row
      // straight in (and to the optimistic-snapshot storage) so the badge,
      // header and account menu repaint without a refetch race.
      qc.setQueryData(SESSION_QUERY_KEY, (prev: unknown) => {
        const session = prev as { user?: unknown } | null | undefined
        return session?.user ? { ...session, user } : prev
      })
      setStoredUser(user)
      qc.invalidateQueries({ queryKey: USER_QUERY_KEY })
    },
  })

export const userQueries = {
  me: sessionQuery,
  updateMe,
}
