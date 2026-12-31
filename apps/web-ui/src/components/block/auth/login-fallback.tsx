import { useAppForm } from '@cloudrive/shared/hooks'
import { Button, FieldError, Input, Turnstile, type TurnstileHandle } from '@cloudrive/shared/ui'
import { useNavigate } from '@tanstack/react-router'
import { Eye, EyeOff, Fingerprint, LockKeyhole, Mail } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import z from 'zod'

import type { OAuthProvider } from '@/lib/auth/client'

import { MagicLinkSchema, SignInSchema } from '@/lib/api/dtos/auth/schema'
import { signInWithEmail, signInWithMagicLink } from '@/lib/auth/email-auth'

interface LoginFallbackProps {
  passwordAvailable: boolean
  magicAvailable: boolean
  oidcName?: string
  turnstileSiteKey?: string
  onOAuth: (provider: OAuthProvider) => void
}

export default function LoginFallback({
  passwordAvailable,
  magicAvailable,
  oidcName,
  turnstileSiteKey,
  onOAuth,
}: LoginFallbackProps) {
  const [useLink, setUseLink] = useState(false)
  const [email, setEmail] = useState('')
  const magic = !passwordAvailable || (magicAvailable && useLink)

  return (
    <div className="flex w-full min-w-0 flex-col gap-[20px] wrap-anywhere">
      {(passwordAvailable || magicAvailable) && (
        <EmailForm
          key={magic ? 'magic-link' : 'password'}
          magic={magic}
          email={email}
          turnstileSiteKey={turnstileSiteKey}
          switchMethod={
            passwordAvailable && magicAvailable
              ? (address) => {
                  setEmail(address)
                  setUseLink(!magic)
                }
              : undefined
          }
        />
      )}
      {oidcName && (
        <Button
          type="button"
          variant="outline"
          radius="full"
          className="h-auto min-h-[50px] w-full border-border text-[15px] font-extrabold whitespace-normal shadow-none"
          onClick={() => onOAuth('oidc')}
        >
          <Fingerprint className="size-4" aria-hidden />
          Continue with {oidcName}
        </Button>
      )}
    </div>
  )
}

const linkFormSchema = MagicLinkSchema.extend({ password: z.string().nonoptional() })

interface EmailFormProps {
  magic: boolean
  email: string
  turnstileSiteKey?: string
  switchMethod?: (email: string) => void
}

function EmailForm({ magic, email, turnstileSiteKey, switchMethod }: EmailFormProps) {
  const navigate = useNavigate()
  const [visible, setVisible] = useState(false)
  const [sentTo, setSentTo] = useState<string | null>(null)
  const turnstileRef = useRef<TurnstileHandle>(null)
  const [turnstileToken, setTurnstileToken] = useState('')
  const [turnstileFailed, setTurnstileFailed] = useState(false)
  const waitingForTurnstile = Boolean(turnstileSiteKey) && !turnstileToken && !turnstileFailed

  const form = useAppForm({
    defaultValues: { email, password: '' },
    validators: { onSubmit: magic ? linkFormSchema : SignInSchema },
    onSubmit: async ({ value }) => {
      if (waitingForTurnstile) return
      const credentials = { email: value.email, turnstileToken: turnstileToken || undefined }
      try {
        if (magic) {
          await signInWithMagicLink(credentials)
          setSentTo(value.email)
        } else {
          await signInWithEmail({ ...credentials, password: value.password })
          await navigate({ to: '/dashboard' })
        }
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Sign-in failed. Please try again.')
      } finally {
        turnstileRef.current?.reset()
      }
    },
  })

  function input(name: 'email' | 'password') {
    const password = name === 'password'
    const Icon = password ? LockKeyhole : Mail
    const Visibility = visible ? EyeOff : Eye
    return (
      <form.Field name={name}>
        {(field) => {
          const invalid = field.state.meta.errors.length > 0
          return (
            <div className="flex flex-col gap-[7px]">
              <label
                htmlFor={name}
                className="text-[14.5px] leading-[20px] font-extrabold text-foreground"
              >
                {password ? 'Password' : 'Email address'}
              </label>
              <div className="relative">
                <Icon
                  aria-hidden
                  className="pointer-events-none absolute top-[16px] left-[16px] size-[18px] text-muted-foreground"
                />
                <Input
                  id={name}
                  name={name}
                  required
                  type={password ? (visible ? 'text' : 'password') : 'email'}
                  autoComplete={password ? 'current-password' : 'username'}
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder={password ? 'Enter your password' : 'you@example.com'}
                  className={
                    'h-[50px] rounded-[13px] border-[#bccadb] pl-[45px] text-[16px]! font-semibold shadow-none placeholder:text-muted-foreground focus-visible:border-[#0072ce] focus-visible:ring-2 focus-visible:ring-[#0072ce]/20 sm:text-[15px]! dark:border-input ' +
                    (password ? 'pr-[58px]' : 'pr-4')
                  }
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(event) => field.handleChange(event.target.value)}
                  aria-invalid={invalid}
                  aria-describedby={invalid ? name + '-error' : undefined}
                />
                {password && (
                  <button
                    type="button"
                    className="absolute top-[3px] right-[10px] grid size-[44px] place-items-center rounded-full text-[#526781] hover:text-primary focus-visible:ring-2 focus-visible:ring-ring dark:text-muted-foreground"
                    aria-label={visible ? 'Hide password' : 'Show password'}
                    aria-controls="password"
                    onClick={() => setVisible(!visible)}
                  >
                    <Visibility aria-hidden size={19} />
                  </button>
                )}
              </div>
              {invalid && <FieldError id={name + '-error'} errors={field.state.meta.errors} />}
            </div>
          )
        }}
      </form.Field>
    )
  }

  const SwitchIcon = magic ? LockKeyhole : Mail
  return (
    <form.Subscribe selector={(state) => state.isSubmitting}>
      {(busy) => (
        <>
          {sentTo ? (
            <div
              role="status"
              className="flex flex-col items-center gap-2 rounded-xl border bg-muted/40 p-6 text-center"
            >
              <p className="font-extrabold">Check your inbox</p>
              <p className="text-sm text-muted-foreground">
                We sent a sign-in link to <strong>{sentTo}</strong>. The link expires in 15 minutes.
              </p>
              <Button variant="ghost" size="sm" onClick={() => setSentTo(null)}>
                Use a different email
              </Button>
            </div>
          ) : (
            <form
              className="flex flex-col gap-[18px]"
              noValidate
              aria-busy={busy}
              onSubmit={(event) => {
                event.preventDefault()
                if (!busy) void form.handleSubmit()
              }}
            >
              {input('email')}
              {!magic && input('password')}
              {turnstileSiteKey && (
                <Turnstile
                  ref={turnstileRef}
                  siteKey={turnstileSiteKey}
                  action={magic ? 'magic_link' : 'sign_in'}
                  onToken={setTurnstileToken}
                  onError={() => setTurnstileFailed(true)}
                  className="flex justify-center"
                />
              )}
              <Button
                type="submit"
                disabled={busy || waitingForTurnstile}
                radius="full"
                className="h-auto min-h-[50px] w-full bg-[#0072ce] text-[16px] font-extrabold whitespace-normal text-white shadow-none hover:bg-[#0063b4]"
              >
                {magic
                  ? busy
                    ? 'Sending link…'
                    : 'Email me a sign-in link'
                  : busy
                    ? 'Signing in…'
                    : 'Sign in'}
              </Button>
            </form>
          )}
          {switchMethod && (
            <button
              type="button"
              disabled={busy}
              onClick={() => switchMethod(form.getFieldValue('email'))}
              className="flex min-h-[44px] items-center justify-center gap-[8px] rounded-md text-[14.5px] leading-[21px] font-extrabold text-[#006dc5] hover:underline focus-visible:ring-2 focus-visible:ring-ring sm:min-h-[26px] dark:text-primary"
            >
              <SwitchIcon aria-hidden size={17} />
              {magic ? 'Use a password instead' : 'Use a magic link instead'}
            </button>
          )}
        </>
      )}
    </form.Subscribe>
  )
}
