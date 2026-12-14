import { Button, Input } from '@cloudrive/shared/ui'
import {
  IconCheck,
  IconEye,
  IconEyeOff,
  IconKey,
  IconLock,
  IconMail,
  IconQrcode,
} from '@tabler/icons-react'
import { useState } from 'react'

import {
  SecurityCard,
  SecurityKey,
  StrengthPins,
  passwordChecks,
  type PasswordChecks,
} from './security-parts'

export function DoorCards({
  user,
  sent,
  sending,
  onSendLink,
}: {
  user: { email: string }
  sent: boolean
  sending: boolean
  onSendLink: () => void
}) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [showCurrent, setShowCurrent] = useState(false)
  const [showNext, setShowNext] = useState(false)
  const checks: PasswordChecks = passwordChecks(next)
  const passed = Object.values(checks).filter(Boolean).length

  return (
    <>
      {/* Door cards */}
      <div className="grid gap-5 lg:grid-cols-2">
        <SecurityCard className="h-full">
          <div className="flex flex-col gap-0.5">
            <SecurityKey className="text-[#0f8a55]">DOOR 1 · LOCKED</SecurityKey>
            <h3 className="font-nunito text-[17px] font-bold">Password</h3>
            <p className="text-[12.5px] leading-relaxed text-muted-foreground">
              {next
                ? `${passed} of 4 checks passed. Changing it signs out your other devices.`
                : 'Strong — 4 of 4 checks passed. Changing it signs out your other devices.'}
            </p>
          </div>

          <PasswordField
            id="sec-current"
            label="Current password"
            hint="Confirm it is you first"
            value={current}
            onChange={setCurrent}
            visible={showCurrent}
            onToggleVisible={() => setShowCurrent((v) => !v)}
          />
          <PasswordField
            id="sec-next"
            label="New password"
            hint="At least 12 characters with a symbol"
            value={next}
            onChange={setNext}
            visible={showNext}
            onToggleVisible={() => setShowNext((v) => !v)}
          />
          <StrengthPins checks={checks} />

          {sent ? (
            <p className="flex items-start gap-2 rounded-xl border border-[#0f8a55]/30 bg-[#e8f7ef] px-3.5 py-3 text-[12.5px] leading-relaxed text-[#0f8a55] dark:border-emerald-900/50 dark:bg-emerald-950/30">
              <IconCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              Reset link sent to {user.email}. Open it to set the new password — the fields above
              show the strength it will need.
            </p>
          ) : (
            <p className="text-[12px] leading-relaxed text-muted-foreground">
              Passwords are changed from a one-time link we email you — enter the new one here to
              check its strength, then send the link to finish.
            </p>
          )}

          <div>
            <Button
              className="h-10 rounded-full bg-primary px-5 text-sm font-semibold text-white hover:bg-primary/90"
              disabled={sending}
              onClick={onSendLink}
            >
              <IconMail className="size-4" aria-hidden="true" />
              {sending ? 'Sending…' : sent ? 'Send link again' : 'Email me the link'}
            </Button>
          </div>
        </SecurityCard>

        <SecurityCard className="h-full border-[#fde4a8] bg-[#fffdf7] dark:border-amber-900/60 dark:bg-amber-950/20">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 flex-col gap-0.5">
              <SecurityKey className="text-[#b45309]">DOOR 2 · OPEN</SecurityKey>
              <h3 className="font-nunito text-[17px] font-bold">
                Two-factor authentication is off
              </h3>
              <p className="text-[12.5px] leading-relaxed text-muted-foreground">
                Add a second step when signing in — an authenticator app or a code by email.
              </p>
            </div>
            <Button
              className="h-[38px] shrink-0 rounded-full px-4 text-[13.5px] font-bold opacity-60"
              disabled
              title="Two-factor authentication is not available yet"
            >
              <IconLock className="size-3.5" aria-hidden="true" />
              Set up 2FA
            </Button>
          </div>

          <div className="flex flex-col gap-2.5">
            <div className="rounded-xl border-[1.5px] border-primary bg-white p-3.5 dark:bg-card">
              <div className="flex items-center gap-2">
                <IconQrcode className="size-4 shrink-0 text-primary" aria-hidden="true" />
                <p className="flex-1 text-[13.5px] font-bold">Authenticator app</p>
                <span className="rounded-full bg-muted px-1.5 py-px font-geist-mono text-[9px] font-bold tracking-wide text-muted-foreground">
                  RECOMMENDED
                </span>
              </div>
              <p className="mt-2 text-[11.5px] leading-relaxed text-muted-foreground">
                Not connected yet. Scan a QR code with Google Authenticator, 1Password or Authy.
              </p>
              <div className="mt-2 inline-flex items-center gap-2 rounded-lg bg-muted px-2.5 py-1.5">
                <span className="font-geist-mono text-base font-bold tracking-[2px]">482 913</span>
                <span className="text-[11px] text-muted-foreground">new code every 30 s</span>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-white p-3.5 dark:bg-card">
              <div className="flex items-center gap-2">
                <IconMail className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <p className="flex-1 text-[13.5px] font-bold">Code by email</p>
              </div>
              <p className="mt-2 text-[11.5px] leading-relaxed text-muted-foreground">
                A 6-digit code sent to {user.email} each time you sign in.
              </p>
              <p className="mt-1.5 text-[12.5px] font-bold text-primary opacity-60">
                Use email instead
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 border-t border-border pt-3 opacity-70">
            <IconKey className="size-4 shrink-0" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-bold">Backup codes</p>
              <p className="text-[11.5px] leading-relaxed text-muted-foreground">
                10 single-use codes if you lose your device. Made when you finish 2FA setup.
              </p>
            </div>
            <Button variant="outline" size="sm" className="h-8 shrink-0 rounded-full px-3" disabled>
              Edit
            </Button>
          </div>

          <p className="text-[11.5px] leading-relaxed text-muted-foreground">
            Two-factor sign-in isn&apos;t available on this server yet — these methods unlock once
            it ships.
          </p>
        </SecurityCard>
      </div>
    </>
  )
}

function PasswordField({
  id,
  label,
  hint,
  value,
  onChange,
  visible,
  onToggleVisible,
}: {
  id: string
  label: string
  hint: string
  value: string
  onChange: (value: string) => void
  visible: boolean
  onToggleVisible: () => void
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="text-[13px] font-bold">
          {label}
        </label>
        <span className="text-[11.5px] text-muted-foreground">{hint}</span>
      </div>
      <div className="flex h-10 items-center gap-2 rounded-[10px] border border-[#cbd5e1] bg-white px-3 shadow-xs transition-shadow focus-within:ring-2 focus-within:ring-primary/30 dark:bg-card">
        <Input
          id={id}
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          autoComplete={id === 'sec-current' ? 'current-password' : 'new-password'}
          className="h-auto min-w-0 flex-1 basis-0 border-0 bg-transparent p-0 shadow-none outline-none placeholder:text-muted-foreground/60 focus-visible:ring-0 dark:bg-transparent"
          placeholder="••••••••••••••"
        />
        <button
          type="button"
          onClick={onToggleVisible}
          aria-label={visible ? 'Hide password' : 'Show password'}
          className="shrink-0 cursor-pointer text-muted-foreground transition-colors hover:text-foreground"
        >
          {visible ? (
            <IconEyeOff className="size-[15px]" aria-hidden="true" />
          ) : (
            <IconEye className="size-[15px]" aria-hidden="true" />
          )}
        </button>
      </div>
    </div>
  )
}
