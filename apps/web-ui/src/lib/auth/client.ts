import type { BetterAuthClientPlugin } from 'better-auth/client'

import { createAuthClient } from 'better-auth/client'

import { env } from '@/config/env'

import type { MagicLinkDto, RefreshDto, SignInDto } from '../api/dtos/auth/schema'
import type { TokenPairResponse } from '../api/dtos/auth/types'
import type { Models } from '../api/models'

import { getStoredAccessToken } from './token-storage'

/** Providers that sign in through an OAuth2 redirect. */
export type OAuthProvider = 'google' | 'github' | 'microsoft' | 'oidc'

export type AuthProviders = {
  email_password: boolean
  magic_link: boolean
  password_reset?: boolean
  google: boolean
  github: boolean
  microsoft: boolean
  oidc: boolean
  oidc_name: string
  turnstile: boolean
}

function turnstileHeaders(token?: string): Record<string, string> | undefined {
  return token ? { 'cf-turnstile-response': token } : undefined
}

/**
 * Custom client plugin that maps Authula's endpoints onto the better-auth
 * client. The backend is not a better-auth server, so the built-in
 * signIn/signOut proxies can't be used — these actions give the same
 * ergonomics (typed methods on `authClient`) against the real routes.
 */
const authulaClient = {
  id: 'authula',
  getActions: ($fetch) => ({
    /**
     * Application profile for the bearer token — the /v1/me session probe.
     * The API wraps it in the {data} envelope; callers get the user itself.
     */
    me: async () => {
      const res = await $fetch<{ data: Models.User }>('/v1/me')
      return { ...res, data: res.data?.data ?? null }
    },
    authProviders: async () => {
      const res = await $fetch<{ data: AuthProviders }>('/v1/auth/providers')
      return { ...res, data: res.data?.data ?? null }
    },
    signInEmail: (body: SignInDto, turnstileToken?: string) =>
      $fetch<TokenPairResponse>('/v1/auth/email-password/sign-in', {
        method: 'POST',
        body,
        headers: turnstileHeaders(turnstileToken),
      }),
    magicLinkSignIn: (body: MagicLinkDto & { callback_url: string }, turnstileToken?: string) =>
      $fetch<{ message?: string }>('/v1/auth/magic-link/sign-in', {
        method: 'POST',
        body,
        headers: turnstileHeaders(turnstileToken),
      }),
    magicLinkExchange: (body: { token: string }) =>
      $fetch<TokenPairResponse>('/v1/auth/magic-link/exchange', { method: 'POST', body }),
    requestPasswordReset: (body: { email: string; callback_url?: string }) =>
      $fetch('/v1/auth/email-password/request-password-reset', { method: 'POST', body }),
    changePassword: (body: { token: string; password: string }) =>
      $fetch('/v1/auth/email-password/change-password', { method: 'POST', body }),
    exchangeSessionToken: () =>
      $fetch<TokenPairResponse>('/v1/auth/token', {
        method: 'POST',
        credentials: 'include',
      }),
    /**
     * Start an OAuth2/OIDC sign-in. Authula answers JSON (`{auth_url}`), not a
     * redirect, so the caller navigates to it; `credentials: 'include'` stores
     * the flow cookies the callback validates.
     */
    oauthAuthorize: (provider: OAuthProvider, redirectTo: string) =>
      $fetch<{ auth_url: string }>(
        `/v1/auth/oauth2/authorize/${provider}?redirect_to=${encodeURIComponent(redirectTo)}`,
        { credentials: 'include' }
      ),
    // A request that hangs would block the refresh of every tab.
    refreshTokenPair: (body: RefreshDto) =>
      $fetch<TokenPairResponse>('/v1/auth/token/refresh', {
        method: 'POST',
        body,
        timeout: 30_000,
      }),
    authSignOut: () => $fetch('/v1/auth/sign-out', { method: 'POST' }),
  }),
} satisfies BetterAuthClientPlugin

/**
 * better-auth client used as the app's auth transport. `basePath: '/'` keeps
 * $fetch paths as real server routes (`/v1/me`, `/v1/auth/...`) instead of
 * better-auth's default `/api/auth` prefix.
 */
export const authClient = createAuthClient({
  baseURL: String(env.API_URL),
  basePath: '/',
  fetchOptions: {
    auth: {
      type: 'Bearer',
      token: () => getStoredAccessToken() ?? undefined,
    },
  },
  plugins: [authulaClient],
})
