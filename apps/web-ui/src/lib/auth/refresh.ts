import { authClient } from './client'
import {
  clearAuthTokens,
  getAccessTokenExpiresAt,
  getRefreshTokenExpiresAt,
  getStoredAccessToken,
  getStoredRefreshToken,
  rotateTokenPair,
} from './token-storage'

/**
 * Start a refresh this many milliseconds before the stored expiry so requests
 * never ride on a token that dies mid-flight.
 */
export const REFRESH_SKEW_MS = 30_000

// One refresh at a time in this tab. Web Locks cover the other tabs.
let refreshInFlight: Promise<string | null> | null = null

/**
 * Resolve a usable access token, refreshing proactively.
 *
 * Returns the stored token while it is fresh; when it is missing or inside
 * the refresh skew it exchanges the refresh token for a new pair first.
 * Returns null only when the session is over. Throws when the server could not
 * answer, which must not sign the user out.
 */
export async function getValidAccessToken(): Promise<string | null> {
  const token = getStoredAccessToken()
  const expiresAt = getAccessTokenExpiresAt()

  if (token && (!expiresAt || Date.now() < expiresAt - REFRESH_SKEW_MS)) {
    return token
  }

  return refreshTokens()
}

/** Exchange the refresh token for a new pair. See docs/auth.md. */
export function refreshTokens(): Promise<string | null> {
  if (refreshInFlight) return refreshInFlight

  const before = getStoredRefreshToken()
  // Another tab may have rotated the pair while this one waited for the lock.
  const run = async () => (getStoredRefreshToken() === before ? rotate() : getStoredAccessToken())
  // ponytail: no lock on plain http, where browsers hide Web Locks. Serve over https to get it.
  const locks = navigator.locks as LockManager | undefined

  refreshInFlight = (locks ? locks.request('cloudrive-auth-refresh', run) : run()).finally(() => {
    refreshInFlight = null
  })
  return refreshInFlight
}

async function rotate(): Promise<string | null> {
  const refreshToken = getStoredRefreshToken()
  // Accounts created before refresh tokens existed: let the request decide.
  if (!refreshToken) return getStoredAccessToken()

  const refreshExpiresAt = getRefreshTokenExpiresAt()
  if (refreshExpiresAt && Date.now() >= refreshExpiresAt - REFRESH_SKEW_MS) {
    clearAuthTokens()
    return null
  }

  const { data, error } = await authClient.refreshTokenPair({ refresh_token: refreshToken })
  if (data?.access_token) {
    rotateTokenPair(data)
    return data.access_token
  }
  // Without a lock, another tab can win the exchange. Use its pair.
  if (getStoredRefreshToken() !== refreshToken) return getStoredAccessToken()
  if (error?.status === 401) {
    clearAuthTokens()
    return null
  }
  throw new Error('Could not reach Cloudrive to renew your session. Try again.')
}
