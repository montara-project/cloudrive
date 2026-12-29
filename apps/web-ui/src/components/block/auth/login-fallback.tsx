import { useAppForm } from '@cloudrive/shared/hooks'
import { Button, Field, Separator, Turnstile, type TurnstileHandle } from '@cloudrive/shared/ui'
import { IconFingerprint } from '@tabler/icons-react'
import { useNavigate } from '@tanstack/react-router'
import { AnimatePresence, LazyMotion, domMax, m, useReducedMotion } from 'motion/react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'

import type { OAuthProvider } from '@/lib/auth/client'

import { MagicLinkSchema, SignInSchema } from '@/lib/api/dtos/auth/schema'
import { signInWithEmail, signInWithMagicLink } from '@/lib/auth/email-auth'

/** Which credential form is showing. OIDC is a redirect action, not a mode. */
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

interface LoginFallbackProps {
  passwordAvailable: boolean
  magicAvailable: boolean
  /** Name on the OIDC button; undefined when OIDC is off. */
  oidcName?: string
  turnstileSiteKey?: string
  onOAuth: (provider: OAuthProvider) => void
}

/** Password, magic link and OIDC sign-in, behind the main provider buttons. */
export default function LoginFallback({
  passwordAvailable,
  magicAvailable,
  oidcName,
  turnstileSiteKey,
  onOAuth,
}: LoginFallbackProps) {
  const [mode, setMode] = useState<LoginMode>('password')
  const reduceMotion = useReducedMotion()

  const activeMode: LoginMode = passwordAvailable
    ? magicAvailable
      ? mode
      : 'password'
    : 'magic-link'
  const otherMode: LoginMode = activeMode === 'password' ? 'magic-link' : 'password'
  const formAvailable = passwordAvailable || magicAvailable
  const canSwitch = passwordAvailable && magicAvailable

  const transition = { duration: reduceMotion ? 0 : 0.2, ease: 'easeOut' } as const
  const formMotion = reduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : {
        initial: { opacity: 0, y: 8 },
        animate: { opacity: 1, y: 0 },
        exit: { opacity: 0, y: -8 },
      }

  return (
    <div className="flex w-full min-w-0 flex-col gap-4 wrap-anywhere">
      {/* Height eases with the swap so the card does not jump between the
          one-field magic-link form and the two-field password form. */}
      {formAvailable && (
        <LazyMotion features={domMax}>
          <m.div layout transition={transition}>
            <AnimatePresence mode="wait" initial={false}>
              <m.div key={activeMode} transition={transition} {...formMotion}>
                {activeMode === 'magic-link' ? (
                  <MagicLinkForm turnstileSiteKey={turnstileSiteKey} />
                ) : (
                  <PasswordForm turnstileSiteKey={turnstileSiteKey} />
                )}
              </m.div>
            </AnimatePresence>
          </m.div>
        </LazyMotion>
      )}

      {formAvailable && (canSwitch || oidcName) && <Separator />}

      {canSwitch && (
        <Button
          type="button"
          variant="outline"
          className="h-auto min-h-10 w-full whitespace-normal text-base"
          onClick={() => setMode(otherMode)}
        >
          {MODE_LABEL[otherMode]}
        </Button>
      )}
      {oidcName && (
        <Button
          type="button"
          variant="outline"
          className="h-auto min-h-10 w-full whitespace-normal text-base"
          onClick={() => onOAuth('oidc')}
        >
          <IconFingerprint className="size-4" aria-hidden />
          Continue with {oidcName}
        </Button>
      )}
    </div>
  )
}
