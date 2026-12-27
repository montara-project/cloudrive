'use client'

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@cloudrive/shared/ui/select'
import { useId, useRef, useState } from 'react'

import { CheckIcon } from '@/components/landing/icons'
import { API_URL } from '@/lib/constants/site'
import { type ContactTicket, contactSchema } from '@/lib/validation/contact'

const topics = ['General support', 'Billing', 'Sales', 'Security', 'Other']

type Status =
  | { state: 'idle' }
  | { state: 'loading' }
  | { state: 'success'; ticket: string; email: string }
  | { state: 'error'; message: string }

const inputClass =
  'w-full rounded-xl border border-border bg-card px-4 py-3 text-sm text-foreground placeholder:text-slate-400 focus:outline-2 focus:outline-offset-0 focus:outline-ring'

export function ContactForm() {
  const id = useId()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [topic, setTopic] = useState(topics[0])
  const [message, setMessage] = useState('')
  const [status, setStatus] = useState<Status>({ state: 'idle' })
  const submittingRef = useRef(false)

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submittingRef.current) return

    const parsed = contactSchema.safeParse({ name, email, topic, message })
    if (!parsed.success) {
      setStatus({ state: 'error', message: parsed.error.issues[0].message })
      return
    }

    submittingRef.current = true
    setStatus({ state: 'loading' })
    try {
      const res = await fetch(`${API_URL}/v1/contact`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(parsed.data),
      })
      if (!res.ok) {
        setStatus({ state: 'error', message: 'Something went wrong. Please try again.' })
        return
      }
      const data = (await res.json().catch(() => null)) as ContactTicket | null
      if (!data?.ok) {
        setStatus({ state: 'error', message: 'Something went wrong. Please try again.' })
        return
      }
      setStatus({ state: 'success', ticket: data.ticket ?? '', email: parsed.data.email })
    } catch {
      setStatus({ state: 'error', message: 'Could not reach the server. Please try again.' })
    } finally {
      submittingRef.current = false
    }
  }

  if (status.state === 'success') {
    return (
      <div
        className="flex items-start gap-3 rounded-2xl border border-border bg-card p-6"
        role="status"
      >
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
          <CheckIcon className="size-4" />
        </span>
        <div>
          <p className="font-bold text-foreground">Message sent — ticket {status.ticket}</p>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            Thanks, {name.trim().split(' ')[0]}! We&apos;ll reply to{' '}
            <strong className="text-foreground">{status.email}</strong> within one business day.
          </p>
        </div>
      </div>
    )
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label
            htmlFor={`${id}-name`}
            className="mb-1.5 block text-sm font-semibold text-foreground"
          >
            Name
          </label>
          <input
            id={`${id}-name`}
            type="text"
            name="name"
            autoComplete="name"
            placeholder="Maya Krishnan"
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              if (status.state === 'error') setStatus({ state: 'idle' })
            }}
            className={inputClass}
          />
        </div>
        <div>
          <label
            htmlFor={`${id}-email`}
            className="mb-1.5 block text-sm font-semibold text-foreground"
          >
            Work email
          </label>
          <input
            id={`${id}-email`}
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
            aria-describedby={status.state === 'error' ? `${id}-error` : undefined}
            className={inputClass}
          />
        </div>
      </div>

      <div>
        <label
          htmlFor={`${id}-topic`}
          className="mb-1.5 block text-sm font-semibold text-foreground"
        >
          Topic
        </label>
        <Select name="topic" value={topic} onValueChange={setTopic}>
          <SelectTrigger
            id={`${id}-topic`}
            className="h-auto rounded-xl border-border bg-card px-4 py-3 shadow-none"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="rounded-xl bg-card text-foreground" collisionPadding={8}>
            {topics.map((t) => (
              <SelectItem key={t} value={t} className="rounded-lg hover:bg-muted focus:bg-muted">
                {t}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div>
        <label
          htmlFor={`${id}-message`}
          className="mb-1.5 block text-sm font-semibold text-foreground"
        >
          Message
        </label>
        <textarea
          id={`${id}-message`}
          name="message"
          rows={5}
          placeholder="Tell us what's up — the more detail, the faster we can help."
          value={message}
          onChange={(e) => {
            setMessage(e.target.value)
            if (status.state === 'error') setStatus({ state: 'idle' })
          }}
          className={`${inputClass} resize-y`}
        />
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <button
          type="submit"
          disabled={status.state === 'loading'}
          className="inline-flex items-center justify-center rounded-xl bg-primary px-7 py-3 text-sm font-semibold text-primary-foreground shadow-[0_4px_0_0_#184e77] transition-[transform,background-color,box-shadow] duration-200 hover:-translate-y-0.5 hover:bg-[#106ebe] active:translate-y-0 active:shadow-none disabled:cursor-not-allowed disabled:opacity-60"
        >
          {status.state === 'loading' ? 'Sending…' : 'Send message'}
        </button>
        <div aria-live="polite" className="min-h-5 text-sm">
          {status.state === 'error' && (
            <p id={`${id}-error`} className="font-medium text-destructive" role="alert">
              {status.message}
            </p>
          )}
        </div>
      </div>
    </form>
  )
}
