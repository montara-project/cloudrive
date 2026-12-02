'use client'

import { EMAIL_MESSAGE } from '@cloudrive/shared/dtos'
import { useId, useRef, useState } from 'react'

import { CheckIcon } from '@/components/landing/icons'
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
        className="mx-auto flex w-full max-w-md items-center gap-3 rounded-xl border border-white/20 bg-white/10 px-5 py-4 text-left"
        role="status"
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-amber-400 text-foreground">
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
    <form onSubmit={handleSubmit} noValidate className="mx-auto w-full max-w-md">
      <label htmlFor={inputId} className="mb-2 block text-left text-sm font-semibold text-white">
        Work email
      </label>
      <div className="flex flex-col gap-3 sm:flex-row">
        <input
          id={inputId}
          type="email"
          name="email"
          autoComplete="email"
          placeholder="you@company.com"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value)
            if (status.state === 'error') setStatus({ state: 'idle' })
          }}
          aria-invalid={status.state === 'error'}
          aria-describedby={status.state === 'error' ? `${inputId}-error` : undefined}
          className="h-12 w-full rounded-xl border border-white/25 bg-white px-4 text-sm text-foreground placeholder:text-slate-400 focus:outline-2 focus:outline-offset-0 focus:outline-amber-400"
        />
        <button
          type="submit"
          disabled={status.state === 'loading'}
          className="h-12 shrink-0 rounded-xl bg-primary px-6 text-sm font-semibold whitespace-nowrap text-primary-foreground transition-colors duration-200 hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {status.state === 'loading' ? 'Joining…' : 'Join the waitlist'}
        </button>
      </div>
      <div aria-live="polite" className="mt-2 min-h-5 text-left text-xs">
        {status.state === 'error' && (
          <p id={`${inputId}-error`} className="font-medium text-amber-400" role="alert">
            {status.message}
          </p>
        )}
        {status.state === 'idle' && (
          <p className="text-white/60">Free during beta. No credit card required.</p>
        )}
      </div>
    </form>
  )
}
