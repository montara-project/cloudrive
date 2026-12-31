import type { AuthSession } from '@/types/auth'

import type { Models } from '../api/models'

import { authClient } from './client'
import { REFRESH_SKEW_MS, getValidAccessToken, refreshTokens } from './refresh'
import {
  clearAuthTokens,
  getRefreshTokenExpiresAt,
  getStoredAccessToken,
  getStoredRefreshToken,
  getStoredUser,
  setStoredUser,
} from './token-storage'

// Null means signed out. Every other failure throws, so that an unreachable
// server never looks like a sign-out. See docs/auth.md.
async function getBackendSession(): Promise<AuthSession | null> {
  if (!(await getValidAccessToken())) return null

  let { data: user, error } = await authClient.me()
  if (error?.status === 401) {
    // A token that looked fresh was rejected (key rotation, clock drift).
    // Rotate once before the session is dropped.
    if (await refreshTokens()) ({ data: user, error } = await authClient.me())
    if (error?.status === 401) {
      clearAuthTokens()
      return null
    }
  }
  if (!user) throw new Error('Could not check your session')

  setStoredUser(user)
  const accessToken = getStoredAccessToken() ?? ''
  return {
    user,
    session: { token: accessToken },
    data: {
      accessToken,
      refreshToken: getStoredRefreshToken() ?? undefined,
      provider: 'custom',
    },
  }
}

/**
 * Synchronously resolve the session from locally stored credentials.
 *
 * Used as the session query's `initialData` so gates can mount instantly
 * instead of waiting on `/v1/me`. It answers "probably signed in" — enough to
 * paint the dashboard — while the real probe revalidates in the background and
 * bounces to / if the server disagrees. A dead or missing credential set
 * returns null so first-time visitors and signed-out users probe normally.
 */
export function getOptimisticSession(): AuthSession | null {
  const user = getStoredUser<Models.User>()
  const accessToken = getStoredAccessToken()
  const refreshToken = getStoredRefreshToken()
  const refreshExpiresAt = getRefreshTokenExpiresAt()

  if (!user) return null

  // The access cookie dies with its Max-Age, so its presence already implies
  // "fresh". When it's gone, an alive refresh token means the probe can
  // recover the session — still worth painting optimistically.
  const canRecover =
    refreshToken != null &&
    (refreshExpiresAt == null || Date.now() < refreshExpiresAt - REFRESH_SKEW_MS)

  if (!accessToken && !canRecover) return null

  return {
    user,
    session: { token: accessToken ?? '' },
    data: {
      accessToken: accessToken ?? undefined,
      refreshToken: refreshToken ?? undefined,
      provider: 'custom',
    },
  }
}

/**
 * Get current session.
 * @returns Session object or null if not authenticated. Throws if the server gave no answer.
 */
export async function getSession(): Promise<AuthSession | null> {
  return getBackendSession()
}
