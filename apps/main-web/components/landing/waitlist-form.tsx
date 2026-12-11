'use client'

import { EMAIL_MESSAGE } from '@cloudrive/shared/dtos'
import { useId, useRef, useState } from 'react'

import { CheckIcon, MailIcon } from '@/components/landing/icons'
import { API_URL } from '@/lib/constants/site'
import { type WaitlistEntry, waitlistSchema } from '@/lib/validation/waitlist'

type Status =
  | { state: 'idle' }
  | { state: 'loading' }
  | { state: 'success'; position: number; email: string }
  | { state: 'error'; message: string }

export function WaitlistForm() {
  const inputId = useId()
  const [email, setEmail] = useState('')
  const [status, setStatus] = useState<Status>({ state: 'idle' })
  const submittingRef = useRef(false)

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submittingRef.current) return

    const parsed = waitlistSchema.safeParse({ email })
    if (!parsed.success) {
      setStatus({ state: 'error', message: parsed.error.issues[0].message })
      return
    }

    const failed = (data?: WaitlistEntry) =>
      setStatus({
        state: 'error',
        message:
          data?.error === 'invalid_email'
            ? EMAIL_MESSAGE
            : 'Something went wrong. Please try again.',
      })

    submittingRef.current = true
    setStatus({ state: 'loading' })
    try {
      const res = await fetch(`${API_URL}/v1/waitlist`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(parsed.data),
      })
      if (!res.ok) {
        const errData = (await res.json().catch(() => null)) as WaitlistEntry | null
        failed(errData ?? undefined)
        return
      }
      const data = (await res.json().catch(() => null)) as WaitlistEntry | null
      if (!data?.ok) {
        failed(data ?? undefined)
        return
      }
      setStatus({ state: 'success', position: data.position ?? 0, email: parsed.data.email })
    } catch {
      setStatus({ state: 'error', message: 'Could not reach the server. Please try again.' })
    } finally {
      submittingRef.current = false
    }
  }

  if (status.state === 'success') {
    return (
      <div
        className="flex w-full max-w-[620px] items-center gap-3 rounded-full border border-white/20 bg-white/10 px-6 py-4 text-left"
        role="status"
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-white">
          <CheckIcon className="size-4" />
        </span>
        <p className="text-sm leading-6 text-white">
          You&apos;re <strong>#{status.position.toLocaleString('en-US')}</strong> on the list.
          We&apos;ll email <strong>{status.email}</strong> when your invite is ready.
        </p>
      </div>
    )
  }

  return (
    <div className="w-full max-w-[620px]">
      <form onSubmit={handleSubmit} noValidate>
        <label htmlFor={inputId} className="sr-only">
          Work email
        </label>
        <div className="flex h-[68px] items-center gap-3 rounded-full bg-white py-0 pr-[10px] pl-6 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.55)]">
          <MailIcon className="size-5 shrink-0 text-primary" />
          <input
            id={inputId}
            type="email"
            name="email"
            autoComplete="email"
            placeholder="Work email  ·  you@company.com"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value)
              if (status.state === 'error') setStatus({ state: 'idle' })
            }}
            aria-invalid={status.state === 'error'}
            aria-describedby={status.state === 'error' ? `${inputId}-error` : `${inputId}-hint`}
            className="min-w-0 flex-1 bg-transparent text-[15px] text-foreground outline-none placeholder:text-[#62748e]"
          />
          <button
            type="submit"
            disabled={status.state === 'loading'}
            className="h-12 shrink-0 rounded-full bg-primary px-6 text-[15px] font-extrabold whitespace-nowrap text-white transition-colors duration-200 hover:bg-[#106ebe] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {status.state === 'loading' ? 'Joining…' : 'Join the waitlist →'}
          </button>
        </div>
        <div aria-live="polite" className="mt-3 min-h-5 text-center text-sm">
          {status.state === 'error' ? (
            <p id={`${inputId}-error`} className="font-semibold text-amber-300" role="alert">
              {status.message}
            </p>
          ) : (
            <p id={`${inputId}-hint`} className="text-[#7e97bd]">
              Free during beta. No credit card required.
            </p>
          )}
        </div>
      </form>
    </div>
  )
}
