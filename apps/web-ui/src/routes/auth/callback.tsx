import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'

import SessionLoading from '@/components/block/auth/session-loading'
import { exchangeMagicLinkToken, exchangeSessionToken } from '@/lib/auth/email-auth'
import { getSession } from '@/lib/auth/handler'

/**
 * Landing page for magic-link, OAuth2 (Google, GitHub, Microsoft), and OIDC sign-ins.
 *
 * - Magic link: Authula's /magic-link/verify redirects here with `?token=…`;
 *   we exchange it for a JWT pair via /magic-link/exchange.
 * - OAuth2 / OIDC: Authula sets an HttpOnly session cookie and redirects here;
 *   we trade that cookie for a bearer JWT pair via POST /v1/auth/token.
 * - Refused sign-in: arrives with `?error=…`, see CALLBACK_ERRORS.
 */
const CALLBACK_ERRORS: Record<string, string> = {
  'no-access': 'This account is not allowed to sign in.',
  'verify-email':
    'Confirm your email first. Open the link in your inbox with this browser, then sign in the same way again.',
  'verify-browser':
    'Open the link in the browser where you signed in, or sign in here again to get a new one. If you did not try to sign in, ignore the email.',
  rejected:
    'We could not sign you in. If you already have an account with this email, use the method you signed up with.',
  access_denied: 'Sign-in was cancelled.',
}

export const Route = createFileRoute('/auth/callback')({
  validateSearch: (search: Record<string, unknown>) => ({
    token: typeof search.token === 'string' ? search.token : undefined,
    error: typeof search.error === 'string' ? search.error : undefined,
  }),
  head: () => ({ meta: [{ title: 'Signing in — Cloudrive' }] }),
  component: AuthCallbackPage,
})

function AuthCallbackPage() {
  const navigate = useNavigate()
  const { token, error: callbackError } = Route.useSearch()
  const [error, setError] = useState<string | null>(
    callbackError
      ? (CALLBACK_ERRORS[callbackError] ?? 'Sign-in could not be completed. Please try again.')
      : null
  )
  const inflight = useRef<Promise<boolean> | null>(null)

  useEffect(() => {
    if (callbackError) return
    let cancelled = false

    const run =
      inflight.current ??
      (inflight.current = (async () => {
        if (token) {
          await exchangeMagicLinkToken(token)
          return true
        }

        // OAuth2 / OIDC landing: trade the session cookie for a JWT pair.
        const exchanged = await exchangeSessionToken()
        if (exchanged) return true

        const session = await getSession()
        return Boolean(session)
      })())

    run
      .then((ok) => {
        if (cancelled) return
        if (ok) {
          void navigate({ to: '/dashboard', replace: true })
          return
        }
        setError('Sign-in could not be completed. Please try again.')
      })
      .catch((err) => {
        if (cancelled) return
        setError(err instanceof Error ? err.message : 'Sign-in failed')
      })

    return () => {
      cancelled = true
    }
  }, [callbackError, navigate, token])

  if (error) {
    return (
      <main className="flex min-h-svh flex-col items-center justify-center gap-3 bg-background p-6 text-center font-nunito">
        <p role="alert" className="max-w-md font-medium text-balance text-destructive">
          {error}
        </p>
        <button
          type="button"
          className="text-sm text-primary underline underline-offset-4"
          onClick={() => void navigate({ to: '/sign-in', replace: true })}
        >
          Back to sign in
        </button>
      </main>
    )
  }

  return <SessionLoading message="Completing sign in…" />
}
