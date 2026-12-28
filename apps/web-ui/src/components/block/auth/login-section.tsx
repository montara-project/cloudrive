import { CloudriveLogo, Icons } from '@cloudrive/shared/block'
import { useAppForm } from '@cloudrive/shared/hooks'
import { cn } from '@cloudrive/shared/lib'
import {
  Button,
  Field,
  FieldDescription,
  Separator,
  Turnstile,
  type TurnstileHandle,
} from '@cloudrive/shared/ui'
import { IconFingerprint } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { AnimatePresence, LazyMotion, domMax, m, useReducedMotion } from 'motion/react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'

import { env } from '@/config/env'
import { MagicLinkSchema, SignInSchema } from '@/lib/api/dtos/auth/schema'
import {
  getAuthProviders,
  signInWithEmail,
  signInWithGoogle,
  signInWithMagicLink,
  signInWithOidc,
} from '@/lib/auth/email-auth'

/** Which credential form the card is showing. Google/OIDC are redirect actions, not modes. */
type LoginMode = 'magic-link' | 'password'

const MODE_LABEL: Record<LoginMode, string> = {
  'magic-link': 'Magic link',
  password: 'Email & password',
}

function PasswordForm({ turnstileSiteKey }: { turnstileSiteKey?: string }) {
  const navigate = useNavigate()
  const [isLoading, setIsLoading] = useState(false)
  const turnstileRef = useRef<TurnstileHandle>(null)
  const [turnstileToken, setTurnstileToken] = useState('')
  const [turnstileFailed, setTurnstileFailed] = useState(false)
  const waitingForTurnstile = Boolean(turnstileSiteKey) && !turnstileToken && !turnstileFailed

  const form = useAppForm({
    defaultValues: {
      email: '',
      password: '',
    },
    validators: {
      onSubmit: SignInSchema,
    },
    onSubmit: async ({ value }) => {
      setIsLoading(true)

      try {
        await signInWithEmail({
          ...value,
          turnstileToken: turnstileToken || undefined,
        })
        navigate({ to: '/dashboard' })
      } catch (error) {
        const message = error instanceof Error ? error.message : 'An error occurred'
        toast.error(message)
      } finally {
        setIsLoading(false)
        turnstileRef.current?.reset()
      }
    },
  })

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        form.handleSubmit()
      }}
    >
      <form.AppField
        name="email"
        children={(field) => <field.TextField label="Email" placeholder="Email" asterisk />}
      />

      <form.AppField
        name="password"
        children={(field) => (
          <field.PasswordField
            label="Password"
            placeholder="Password"
            className="ps-2 sm:ps-4"
            asterisk
          />
        )}
      />

      {turnstileSiteKey && (
        <Turnstile
          ref={turnstileRef}
          siteKey={turnstileSiteKey}
          action="sign_in"
          onToken={setTurnstileToken}
          onError={() => setTurnstileFailed(true)}
          className="flex justify-center"
        />
      )}

      <Field>
        <Button
          type="submit"
          disabled={isLoading || waitingForTurnstile}
          className="h-auto min-h-10 w-full whitespace-normal text-base"
        >
          {isLoading ? 'Signing in...' : 'Sign in'}
        </Button>
      </Field>
    </form>
  )
}

function MagicLinkForm({ turnstileSiteKey }: { turnstileSiteKey?: string }) {
  const [isLoading, setIsLoading] = useState(false)
  const [sentTo, setSentTo] = useState<string | null>(null)
  const turnstileRef = useRef<TurnstileHandle>(null)
  const [turnstileToken, setTurnstileToken] = useState('')
  const [turnstileFailed, setTurnstileFailed] = useState(false)
  const waitingForTurnstile = Boolean(turnstileSiteKey) && !turnstileToken && !turnstileFailed

  const form = useAppForm({
    defaultValues: {
      email: '',
    },
    validators: {
      onSubmit: MagicLinkSchema,
    },
    onSubmit: async ({ value }) => {
      setIsLoading(true)

      try {
        await signInWithMagicLink({
          email: value.email,
          turnstileToken: turnstileToken || undefined,
        })
        setSentTo(value.email)
      } catch (error) {
        const message = error instanceof Error ? error.message : 'An error occurred'
        toast.error(message)
      } finally {
        setIsLoading(false)
        turnstileRef.current?.reset()
      }
    },
  })

  if (sentTo) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-lg border border-border bg-muted/40 p-6 text-center">
        <p className="font-medium">Check your inbox</p>
        <p className="text-sm text-muted-foreground">
          We sent a sign-in link to <span className="font-medium text-foreground">{sentTo}</span>.
          The link expires in 15 minutes.
        </p>
        <Button variant="ghost" size="sm" onClick={() => setSentTo(null)}>
          Use a different email
        </Button>
      </div>
    )
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        form.handleSubmit()
      }}
    >
      <form.AppField
        name="email"
        children={(field) => <field.TextField label="Email" placeholder="Email" asterisk />}
      />

      {turnstileSiteKey && (
        <Turnstile
          ref={turnstileRef}
          siteKey={turnstileSiteKey}
          action="magic_link"
          onToken={setTurnstileToken}
          onError={() => setTurnstileFailed(true)}
          className="flex justify-center"
        />
      )}

      <Field>
        <Button
          type="submit"
          disabled={isLoading || waitingForTurnstile}
          className="h-auto min-h-10 w-full whitespace-normal text-base"
        >
          {isLoading ? 'Sending link...' : 'Email me a sign-in link'}
        </Button>
      </Field>
    </form>
  )
}

export default function LoginSection({ className, ...props }: React.ComponentProps<'div'>) {
  const [mode, setMode] = useState<LoginMode>('password')
  const reduceMotion = useReducedMotion()

  const { data: providers } = useQuery({
    queryKey: ['auth/providers'],
    queryFn: getAuthProviders,
    staleTime: 5 * 60 * 1000,
    retry: false,
  })

  const passwordAvailable = providers?.email_password !== false
  const googleAvailable = providers?.google !== false
  const oidcAvailable = providers?.oidc === true
  const oidcName = providers?.oidc_name || 'Pocket ID'
  const turnstileSiteKey = providers?.turnstile === false ? undefined : env.VITE_TURNSTILE_SITE_KEY

  const magicAvailable = providers?.magic_link !== false
  const activeMode: LoginMode = passwordAvailable
    ? magicAvailable
      ? mode
      : 'password'
    : 'magic-link'

  const alternatives: Array<{ id: LoginMode | 'google' | 'oidc'; label: string }> = []
  if (activeMode === 'magic-link' && passwordAvailable) {
    alternatives.push({ id: 'password', label: MODE_LABEL.password })
  } else if (activeMode === 'password' && magicAvailable) {
    alternatives.push({ id: 'magic-link', label: MODE_LABEL['magic-link'] })
  }
  if (oidcAvailable) {
    alternatives.push({ id: 'oidc', label: `Continue with ${oidcName}` })
  }
  if (googleAvailable) {
    alternatives.push({ id: 'google', label: 'Google' })
  }

  const handleAlternative = (id: LoginMode | 'google' | 'oidc') => {
    if (id === 'google' || id === 'oidc') {
      const start = id === 'google' ? signInWithGoogle : signInWithOidc
      start().catch((err: unknown) => {
        toast.error(err instanceof Error ? err.message : 'Sign-in could not be started')
      })
      return
    }
    setMode(id)
  }

  const transition = { duration: reduceMotion ? 0 : 0.2, ease: 'easeOut' } as const
  const formMotion = reduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : {
        initial: { opacity: 0, y: 8 },
        animate: { opacity: 1, y: 0 },
        exit: { opacity: 0, y: -8 },
      }

  return (
    <div className={cn('flex min-w-0 flex-col gap-4 wrap-anywhere', className)} {...props}>
      <div className="@container flex flex-col items-center gap-2 text-center">
        <CloudriveLogo
          size="lg"
          className="max-w-full @max-[14rem]:flex-col @max-[14rem]:[&>span]:text-xl"
        />
        <p className="text-sm text-muted-foreground">All your clouds. One drive.</p>
      </div>

      {/* Height eases with the swap so the card does not jump between the
          one-field magic-link form and the two-field password form. */}
      <LazyMotion features={domMax}>
        <m.div layout transition={transition}>
          <AnimatePresence mode="wait" initial={false}>
            <m.div key={activeMode} transition={transition} {...formMotion}>
              {activeMode === 'magic-link' ? (
                magicAvailable && <MagicLinkForm turnstileSiteKey={turnstileSiteKey} />
              ) : (
                <PasswordForm turnstileSiteKey={turnstileSiteKey} />
              )}
            </m.div>
          </AnimatePresence>
        </m.div>
      </LazyMotion>

      {alternatives.length > 0 && (
        <>
          <Separator />

          <div className="flex flex-col gap-2">
            {alternatives.map((item) => (
              <Button
                key={item.id}
                type="button"
                variant="outline"
                className="flex h-auto min-h-10 w-full whitespace-normal items-center justify-center text-center text-base"
                aria-pressed={item.id === 'google' || item.id === 'oidc' ? undefined : false}
                onClick={() => handleAlternative(item.id)}
              >
                {item.id === 'google' && <Icons.googleColorful />}
                {item.id === 'oidc' && <IconFingerprint className="size-4" aria-hidden />}
                <span>{item.label}</span>
              </Button>
            ))}
          </div>
        </>
      )}

      <FieldDescription className="sm:px-6 text-center">
        By clicking continue, you agree to our{' '}
        <a className="inline-block" href={`${env.MAIN_URL}/terms`} target="_blank" rel="noreferrer">
          Terms of Service
        </a>{' '}
        and{' '}
        <span className="inline-block">
          <a href={`${env.MAIN_URL}/privacy`} target="_blank" rel="noreferrer">
            Privacy Policy
          </a>
          .
        </span>
      </FieldDescription>
    </div>
  )
}
