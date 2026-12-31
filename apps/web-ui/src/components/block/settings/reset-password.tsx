import { CloudriveLogo } from '@cloudrive/shared/block'
import { useAppForm } from '@cloudrive/shared/hooks'
import { BusyLabel, Button, Input } from '@cloudrive/shared/ui'
import { IconAlertCircle, IconLink, IconLock, IconEye, IconEyeOff } from '@tabler/icons-react'
import { Link, useLocation } from '@tanstack/react-router'
import { useState } from 'react'

import { authClient } from '@/lib/auth/client'

import { passwordIssues, resetToken, readToken } from './password-model'

export const securityButton =
  'h-11 rounded-full bg-[#0078d4] hover:bg-[#0068ba] px-5 font-extrabold text-white disabled:opacity-100 disabled:bg-[#e7eff8] disabled:text-[#597497] dark:disabled:bg-muted dark:disabled:text-muted-foreground'
const fields = [
  ['link', 'Reset link from your email', 'Paste the complete link', IconLink],
  ['password', 'New password', 'Enter a new password', IconLock],
  ['confirm', 'Confirm password', 'Repeat your new password', IconLock],
] as const

export function ChangePassword({ token, onChanged }: { token?: string; onChanged?: () => void }) {
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [shown, setShown] = useState({ link: false, password: false, confirm: false })
  const form = useAppForm({
    defaultValues: { link: '', password: '', confirm: '' },
    onSubmit: async ({ value }) => {
      const code = token || resetToken(value.link, window.location.origin)
      const issues = passwordIssues(value.password, value.confirm)
      if (!code || issues.password || issues.confirm) return
      setError('')
      try {
        const result = await authClient.changePassword({ token: code, password: value.password })
        if (result.error) {
          setError('Password change failed. Check the link or request a new one.')
          return
        }
        form.reset()
        if (onChanged) onChanged()
        else setDone(true)
      } catch {
        setError('Could not reach Cloudrive. Try again.')
      }
    },
  })
  if (done)
    return (
      <p role="status">
        Password changed.{' '}
        <Link className="underline" to="/sign-in">
          Continue to sign in
        </Link>
      </p>
    )
  return (
    <form
      noValidate
      onChange={() => {
        if (error) setError('')
      }}
      onSubmit={(e) => {
        e.preventDefault()
        void form.handleSubmit()
      }}
    >
      <form.Subscribe selector={(state) => [state.values, state.isSubmitting] as const}>
        {([values, pending]) => {
          const issues = {
            link:
              token || resetToken(values.link, window.location.origin)
                ? ''
                : 'Paste the complete reset link.',
            ...passwordIssues(values.password, values.confirm),
          }
          return (
            <fieldset disabled={pending} className="space-y-6 min-w-0">
              {fields.map(([key, label, placeholder, Icon]) =>
                key === 'link' && token ? null : (
                  <form.AppField key={key} name={key}>
                    {(field) => {
                      const id = 'reset-' + key
                      const issue =
                        field.state.value &&
                        (field.state.meta.isBlurred ||
                          key === 'confirm' ||
                          (field.state.value.length >= 8 && key === 'password'))
                          ? issues[key]
                          : ''
                      return (
                        <div className="space-y-2">
                          <div className="flex flex-wrap gap-x-2 items-center justify-between">
                            <label htmlFor={id} className="font-bold leading-[21px]">
                              {label}{' '}
                              <span aria-hidden className="text-destructive">
                                *
                              </span>
                            </label>
                            {key === 'password' && (
                              <span id="reset-hint" className="text-[13px] text-muted-foreground">
                                At least 8 characters
                              </span>
                            )}
                          </div>
                          <div className="relative">
                            <Icon className="absolute pointer-events-none size-[18px] text-muted-foreground left-[14px] top-1/2 -translate-y-1/2" />
                            <Input
                              required
                              id={id}
                              name={key}
                              autoComplete={key === 'link' ? 'off' : 'new-password'}
                              autoCapitalize="none"
                              spellCheck={false}
                              type={shown[key] ? 'text' : 'password'}
                              placeholder={placeholder}
                              className="h-12 rounded-[10px] border-[#cbdbee] bg-background px-[42px] text-base font-semibold text-inherit shadow-none placeholder:text-[#5b7190] focus-visible:border-[#0078d4] focus-visible:ring-2 focus-visible:ring-[#0078d4]/15 aria-invalid:border-destructive aria-invalid:ring-0 md:text-[15px] dark:border-input dark:placeholder:text-muted-foreground"
                              value={field.state.value}
                              onChange={(e) => field.handleChange(e.target.value)}
                              onBlur={field.handleBlur}
                              aria-invalid={!!issue}
                              aria-describedby={
                                issue
                                  ? id + '-error'
                                  : key === 'password'
                                    ? 'reset-hint'
                                    : undefined
                              }
                            />
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="absolute right-1 top-1/2 -translate-y-1/2 size-11 text-muted-foreground"
                              aria-label={(shown[key] ? 'Hide ' : 'Show ') + label.toLowerCase()}
                              onClick={() => setShown((prev) => ({ ...prev, [key]: !prev[key] }))}
                            >
                              {shown[key] ? <IconEyeOff /> : <IconEye />}
                            </Button>
                          </div>
                          {issue && (
                            <p
                              role="alert"
                              id={id + '-error'}
                              className="flex items-center gap-2 text-sm font-bold text-destructive"
                            >
                              <IconAlertCircle className="size-4 shrink-0" />
                              {issue}
                            </p>
                          )}
                        </div>
                      )
                    }}
                  </form.AppField>
                )
              )}
              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
              <div className="flex justify-end border-t pt-4">
                <Button
                  variant="primary"
                  type="submit"
                  className={securityButton + (token ? ' w-full' : '')}
                  disabled={pending || !!(issues.link || issues.password || issues.confirm)}
                >
                  {pending ? <BusyLabel>Saving…</BusyLabel> : 'Change password'}
                </Button>
              </div>
            </fieldset>
          )
        }}
      </form.Subscribe>
    </form>
  )
}

export default function ResetPassword() {
  const token = useLocation({ select: (location) => readToken(location.hash) })
  return (
    <main className="bg-finegrid grid min-h-svh place-items-center bg-[#f2f6fa] p-3 font-nunito sm:p-6 dark:bg-background">
      <section className="flex w-full max-w-md min-w-0 flex-col gap-4 wrap-anywhere rounded-[20px] bg-white p-5 ring-1 ring-border ring-inset sm:p-8 dark:bg-card">
        <div className="flex flex-col items-center gap-[10px] text-center">
          <CloudriveLogo size="lg" className="max-w-full flex-wrap justify-center" />
          <p className="text-[15px] leading-[22px] font-semibold text-muted-foreground">
            All your clouds. One drive.
          </p>
        </div>
        <div>
          <h1 className="text-2xl font-black tracking-tight sm:text-[28px]">Set a new password</h1>
          <p className="mt-1 text-[15px] font-semibold text-muted-foreground">
            Choose a new password for your Cloudrive account.
          </p>
        </div>
        {token ? (
          <ChangePassword key={token} token={token} />
        ) : (
          <p>Open the complete password reset link from your email.</p>
        )}
      </section>
    </main>
  )
}
