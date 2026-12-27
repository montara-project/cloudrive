import { useAppForm } from '@cloudrive/shared/hooks'
import { BusyLabel, Button } from '@cloudrive/shared/ui'
import { Link, useLocation } from '@tanstack/react-router'
import { useState } from 'react'

import PageHeader from '@/components/layout/page-header'
import { authClient } from '@/lib/auth/client'

function readToken(hash: string) {
  return new URLSearchParams(hash).get('token')
}

export function ChangePassword({ token }: { token?: string }) {
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const form = useAppForm({
    defaultValues: { link: '', password: '', confirm: '' },
    onSubmit: async ({ value }) => {
      let resetToken = token
      if (!resetToken) {
        try {
          const url = new URL(value.link.trim())
          if (url.origin === window.location.origin && url.pathname === '/reset-password')
            resetToken = readToken(url.hash.slice(1)) ?? undefined
        } catch {
          setError('Paste the complete reset link.')
          return
        }
      }
      if (!resetToken) {
        setError('Paste the complete reset link.')
        return
      }
      if (value.password !== value.confirm) {
        setError('Passwords do not match.')
        return
      }
      const bytes = new TextEncoder().encode(value.password).length
      if (value.password.length < 8 || bytes > 128) {
        setError('Use at least 8 characters and at most 128 bytes.')
        return
      }
      setError('')
      try {
        const result = await authClient.changePassword({
          token: resetToken,
          password: value.password,
        })
        if (result.error) {
          setError('Password change failed. Check the link or request a new one.')
          return
        }
        form.reset()
        setDone(true)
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
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        void form.handleSubmit()
      }}
    >
      {!token && (
        <form.AppField
          name="link"
          children={(field) => (
            <field.PasswordField
              label="Reset link from your email"
              placeholder="Paste the complete link"
              asterisk
            />
          )}
        />
      )}
      <form.AppField
        name="password"
        children={(field) => (
          <field.PasswordField label="New password" placeholder="At least 8 characters" asterisk />
        )}
      />
      <form.AppField
        name="confirm"
        children={(field) => (
          <field.PasswordField
            label="Confirm password"
            placeholder="Repeat your password"
            asterisk
          />
        )}
      />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <form.Subscribe
        selector={(state) => state.isSubmitting}
        children={(pending) => (
          <Button
            type="submit"
            autoHeight
            className="py-1.5 whitespace-normal wrap-anywhere"
            disabled={pending}
          >
            {pending ? <BusyLabel>Saving…</BusyLabel> : 'Change password'}
          </Button>
        )}
      />
    </form>
  )
}

export default function ResetPassword() {
  const token = useLocation({ select: (location) => readToken(location.hash) })
  return (
    <main className="mx-auto mt-24 flex max-w-md flex-col gap-5 rounded-2xl border bg-card p-3 sm:p-6">
      <PageHeader title="Set a new password" />
      {token ? (
        <ChangePassword key={token} token={token} />
      ) : (
        <p>Open the complete password reset link from your email.</p>
      )}
    </main>
  )
}
