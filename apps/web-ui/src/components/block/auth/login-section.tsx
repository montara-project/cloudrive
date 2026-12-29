import { Icons } from '@cloudrive/shared/block'
import { Button } from '@cloudrive/shared/ui'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'

import type { OAuthProvider } from '@/lib/auth/client'

import { env } from '@/config/env'
import { getAuthProviders, startOAuthSignIn } from '@/lib/auth/email-auth'

import LoginFallback from './login-fallback'

/** Storage providers Cloudrive connects, with their brand dot. */
const STORAGE_PROVIDERS = [
  { name: 'Google Drive', dot: 'bg-[#1A73E8]' },
  { name: 'S3 / B2', dot: 'bg-[#22B07D]' },
  { name: 'OneDrive', dot: 'bg-[#F0A90E]' },
  { name: 'Dropbox', dot: 'bg-[#9B7BFF]' },
]

function handleOAuth(provider: OAuthProvider) {
  startOAuthSignIn(provider).catch((err: unknown) => {
    toast.error(err instanceof Error ? err.message : 'Sign-in could not be started')
  })
}

export default function LoginSection() {
  const [showFallback, setShowFallback] = useState(false)

  const { data: providers } = useQuery({
    queryKey: ['auth/providers'],
    queryFn: getAuthProviders,
    staleTime: 5 * 60 * 1000,
    retry: false,
  })

  const oauthButtons = [
    {
      id: 'google' as const,
      name: 'Google',
      // The glyph fills 24 of its 32 units, so 24px draws the 18px logo.
      icon: <Icons.googleColorful className="-m-[3px] size-6" aria-hidden />,
      available: providers?.google !== false,
    },
    {
      id: 'microsoft' as const,
      name: 'Microsoft',
      icon: <Icons.microsoft className="size-[17px]" aria-hidden />,
      available: providers?.microsoft === true,
    },
    {
      id: 'github' as const,
      name: 'GitHub',
      icon: <Icons.github className="size-[19px] text-foreground" aria-hidden />,
      available: providers?.github === true,
    },
  ].filter((button) => button.available)

  const passwordAvailable = providers?.email_password !== false
  const magicAvailable = providers?.magic_link !== false
  const oidcName = providers?.oidc ? providers.oidc_name || 'Pocket ID' : undefined
  const hasFallback = passwordAvailable || magicAvailable || Boolean(oidcName)
  const fallbackOpen = showFallback || oauthButtons.length === 0

  return (
    <div className="flex w-full max-w-[552px] min-w-0 flex-col items-center gap-5.5 rounded-3xl border border-border bg-background px-5 py-10 font-nunito shadow-[0_20px_48px_#0F172B1A] sm:px-11 dark:bg-card">
      <div className="flex flex-col items-center gap-2.5 text-center">
        <h1 className="flex items-center gap-3 text-[32px] leading-[1.45] font-black text-foreground">
          <img src="/static/images/cloudrive.png" alt="" className="size-9.5" />
          Cloudrive
        </h1>
        <p className="text-[15px] leading-[1.45] font-semibold text-muted-foreground">
          All your clouds. One drive.
        </p>
      </div>

      <ul aria-label="Supported storage" className="flex flex-wrap justify-center gap-2">
        {STORAGE_PROVIDERS.map(({ name, dot }) => (
          <li
            key={name}
            className="flex items-center gap-[7px] rounded-full border border-border bg-card px-3 py-1.5 font-geist-mono text-[10.5px] leading-[13px] font-bold text-muted-foreground dark:bg-background"
          >
            <span className={`size-2 rounded-full ${dot}`} aria-hidden />
            {name}
          </li>
        ))}
      </ul>

      {oauthButtons.length > 0 && (
        <div className="flex w-full flex-col gap-3">
          {oauthButtons.map(({ id, name, icon }) => (
            <Button
              key={id}
              type="button"
              variant="outline"
              radius="full"
              className="h-auto min-h-12.5 w-full gap-2 border-[1.5px] border-border text-[15px] font-extrabold whitespace-normal text-foreground shadow-none dark:bg-card dark:hover:bg-accent"
              onClick={() => handleOAuth(id)}
            >
              {icon}
              Sign in with {name}
            </Button>
          ))}
        </div>
      )}

      {hasFallback && oauthButtons.length > 0 && (
        <button
          type="button"
          aria-expanded={fallbackOpen}
          aria-controls="login-fallback"
          className="cursor-pointer rounded-sm text-sm font-semibold text-muted-foreground underline underline-offset-4 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-hidden"
          onClick={() => setShowFallback((open) => !open)}
        >
          Other ways to sign in
        </button>
      )}
      <div id="login-fallback" hidden={!hasFallback || !fallbackOpen} className="w-full">
        {hasFallback && fallbackOpen && (
          <LoginFallback
            passwordAvailable={passwordAvailable}
            magicAvailable={magicAvailable}
            oidcName={oidcName}
            turnstileSiteKey={
              providers?.turnstile === false ? undefined : env.VITE_TURNSTILE_SITE_KEY
            }
            onOAuth={handleOAuth}
          />
        )}
      </div>

      <p className="max-w-[400px] text-center text-[12.5px] leading-[1.45] font-semibold text-muted-foreground">
        By signing in, you agree to our{' '}
        <a
          className="hover:underline focus-visible:underline"
          href={`${env.MAIN_URL}/terms`}
          target="_blank"
          rel="noreferrer"
        >
          Terms of Service
        </a>{' '}
        and{' '}
        <a
          className="hover:underline focus-visible:underline"
          href={`${env.MAIN_URL}/privacy`}
          target="_blank"
          rel="noreferrer"
        >
          Privacy Policy
        </a>
        .
      </p>
    </div>
  )
}
