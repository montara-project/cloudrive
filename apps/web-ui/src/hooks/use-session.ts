import { SESSION_POLL_INTERVAL_MS } from '@cloudrive/shared/constants'
import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { toast } from 'sonner'

import type { Models } from '@/lib/api/models'
import type { AuthSession } from '@/types/auth'

import { signOut } from '@/lib/auth/email-auth'
import { getOptimisticSession, getSession } from '@/lib/auth/handler'
import { clearAuthTokens, getStoredUser, SESSION_QUERY_KEY } from '@/lib/auth/token-storage'

export { SESSION_QUERY_KEY }

/** How soon to ask again when the server gave no answer and no session is known. */
const SESSION_RETRY_INTERVAL_MS = 10_000

// The single session source for the whole app. Null means signed out, an error
// keeps the last known session. See docs/auth.md.
export const sessionQuery = () =>
  queryOptions({
    queryKey: SESSION_QUERY_KEY,
    queryFn: getSession,
    // Always check again when signed out, or when another tab changed the user.
    staleTime: ({ state }) =>
      state.data && state.data.user.id === getStoredUser<Models.User>()?.id
        ? SESSION_POLL_INTERVAL_MS
        : 0,
    refetchInterval: ({ state }) => {
      if (state.data) return SESSION_POLL_INTERVAL_MS
      return state.status === 'error' ? SESSION_RETRY_INTERVAL_MS : false
    },
    // Paints at once for returning users. The date makes the first mount check it.
    initialData: () => getOptimisticSession() ?? undefined,
    initialDataUpdatedAt: 0,
  })

/**
 * Read the current session.
 *
 * `isPending` is the "we don't know yet" state — callers must render a loading
 * layer while it is true. Only `data === null` means signed out; `undefined`
 * with `isError` means the server could not be reached.
 */
export function useSession() {
  return useQuery(sessionQuery())
}

/**
 * Sign out and return to /sign-in.
 *
 * The cached session is dropped before navigating so no gate can briefly
 * re-render as authenticated on the way out.
 */
export function useSignOut() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [isSigningOut, setIsSigningOut] = useState(false)

  const handleSignOut = async () => {
    setIsSigningOut(true)
    try {
      await signOut()
    } finally {
      clearAuthTokens()
      queryClient.clear()
      toast.success('Signed out')
      navigate({ to: '/sign-in', replace: true })
      setIsSigningOut(false)
    }
  }

  return { signOut: handleSignOut, isSigningOut }
}

export type { AuthSession }
