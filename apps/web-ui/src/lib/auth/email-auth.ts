import { env } from '@/config/env'

import { type AuthProviders, authClient } from './client'
import { persistTokenPair } from './token-storage'

interface SignInWithEmailParams {
  email: string
  password: string
  turnstileToken?: string
}

/**
 * Normalize a better-fetch `{ error }` into a thrown Error with a readable
 * message, matching what callers used to get from the axios path. The server's
 * error body (e.g. `{"message": "Invalid credentials"}`) rides on
 * `error.error`.
 */
function throwAuthError(error: {
  status?: number
  statusText?: string
  message?: string
  error?: { message?: string }
}): never {
  throw new Error(
    error.error?.message || error.message || error.statusText || 'Authentication request failed'
  )
}

/** Fetch which sign-in methods the API currently accepts. */
export async function getAuthProviders(): Promise<AuthProviders> {
  const { data } = await authClient.authProviders()
  return (
    data ?? {
      email_password: true,
      magic_link: true,
      google: true,
      oidc: false,
      oidc_name: 'Pocket ID',
      turnstile: false,
    }
  )
}

/**
 * Authenticate against the backend (VITE_API_URL) with email + password.
 */
export async function signInWithEmail({ email, password, turnstileToken }: SignInWithEmailParams) {
  const { data, error } = await authClient.signInEmail({ email, password }, turnstileToken)

  if (error) {
    throwAuthError(error)
  }

  if (!data?.access_token) {
    throw new Error('Sign-in response did not include an access token')
  }

  persistTokenPair(data)
  return data
}

/**
 * Start the Google OAuth2 flow. Authula's authorize endpoint redirects the
 * browser to Google; `redirect_to` (validated against the server's trusted
 * origins) is where the callback lands afterwards — our /auth/callback page.
 */
export function signInWithGoogle() {
  const redirectTo = `${window.location.origin}/auth/callback`
  window.location.href = `${env.VITE_API_URL}/v1/auth/oauth2/authorize/google?redirect_to=${encodeURIComponent(redirectTo)}`
}

/**
 * Start the generic OIDC SSO flow (Pocket ID, Keycloak, …).
 */
export function signInWithOidc() {
  const redirectTo = `${window.location.origin}/auth/callback`
  window.location.href = `${env.VITE_API_URL}/v1/auth/oauth2/authorize/oidc?redirect_to=${encodeURIComponent(redirectTo)}`
}

/**
 * Request a magic link email. `callback_url` is where Authula redirects after
 * the link is verified — it should point at the app's /auth/callback page.
 */
export async function signInWithMagicLink({
  email,
  turnstileToken,
}: {
  email: string
  turnstileToken?: string
}) {
  const callbackUrl = `${window.location.origin}/auth/callback`
  const { data, error } = await authClient.magicLinkSignIn(
    { email, callback_url: callbackUrl },
    turnstileToken
  )

  if (error) {
    throwAuthError(error)
  }

  return data
}

/**
 * Exchange the verified magic-link token (from the /auth/callback redirect)
 * for a JWT pair and store it.
 */
export async function exchangeMagicLinkToken(token: string) {
  const { data, error } = await authClient.magicLinkExchange({ token })

  if (error) {
    throwAuthError(error)
  }

  if (!data?.access_token) {
    throw new Error('Exchange response did not include an access token')
  }

  persistTokenPair(data)
  return data
}

/**
 * Exchange the HttpOnly session cookie set by an OAuth2/OIDC redirect callback
 * for a bearer JWT pair via POST /v1/auth/token.
 */
export async function exchangeSessionToken() {
  const { data, error } = await authClient.exchangeSessionToken()

  if (error || !data?.access_token) {
    return null
  }

  persistTokenPair(data)
  return data
}

export async function signOut() {
  try {
    await authClient.authSignOut()
  } catch {
    // Session may already be gone server-side; local cleanup still proceeds.
  }
}
