import type { MutationStatus } from '@tanstack/react-query'
import type { ReactNode } from 'react'

import { cn } from '@cloudrive/shared/lib'
import { BusyLabel, Button } from '@cloudrive/shared/ui'
import { IconAlertCircle, IconCheck } from '@tabler/icons-react'

const list = new Intl.ListFormat('en', { type: 'conjunction' })

type Message = { title: string; detail?: string }

type Props = {
  changed: string[]
  status: MutationStatus
  valid?: boolean
  cancel: () => void
  submitLabel: string
  idle: Message & { icon?: ReactNode }
  editing?: { title: string; icon: ReactNode }
  success: Message
  error: Message
}

export function SettingsActions({
  changed,
  status,
  valid = true,
  cancel,
  submitLabel,
  idle,
  editing,
  success,
  error,
}: Props) {
  const busy = status === 'pending'
  const disabled = busy || !changed.length
  const failed = status === 'error' && !!changed.length
  const saved = status === 'success' && !changed.length
  const message = failed
    ? error
    : saved
      ? success
      : changed.length
        ? {
            title: editing?.title ?? 'Unsaved changes',
            detail: list.format(changed.map((label, i) => (i ? label.toLowerCase() : label))),
          }
        : idle

  return (
    <footer className="flex flex-wrap items-center justify-between gap-4 border-t pt-6 text-sm">
      <div role={failed ? 'alert' : 'status'} className="flex min-w-0 items-center gap-2.5">
        <span
          aria-hidden="true"
          className={cn(
            'grid size-[30px] shrink-0 place-items-center rounded-full bg-[#ecf2f8] font-extrabold text-muted-foreground dark:bg-muted',
            changed.length && 'bg-[#e1f0ff] text-[#0067bb] dark:bg-sky-950 dark:text-sky-300',
            saved && 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
            failed && 'bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300'
          )}
        >
          {failed ? (
            <IconAlertCircle className="size-[18px]" />
          ) : saved ? (
            <IconCheck className="size-[18px]" />
          ) : changed.length ? (
            (editing?.icon ?? changed.length)
          ) : (
            (idle.icon ?? 0)
          )}
        </span>
        <div>
          <p
            className={cn(
              'text-[14.5px] leading-5 font-extrabold',
              saved && 'text-emerald-800 dark:text-emerald-300',
              failed && 'text-red-700 dark:text-red-300'
            )}
          >
            {message.title}
          </p>
          {message.detail && (
            <p className="text-[13.5px] leading-[18px] text-muted-foreground">{message.detail}</p>
          )}
        </div>
      </div>
      <div className="ml-auto flex flex-wrap gap-2.5 [&_button]:h-[42px] [&_button]:rounded-full [&_button]:text-sm [&_button]:shadow-none [&_button]:disabled:opacity-100 max-md:[&_button]:h-11">
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          onClick={cancel}
          className="border-border px-[18px] font-bold disabled:text-muted-foreground"
        >
          Cancel
        </Button>
        <Button
          type="submit"
          disabled={disabled || !valid}
          className="bg-[#0075ce] px-5 font-extrabold text-white hover:bg-[#0067bb] disabled:bg-[#e7eff8] disabled:text-[#526781] dark:disabled:bg-muted dark:disabled:text-muted-foreground"
        >
          {busy ? <BusyLabel>Saving…</BusyLabel> : failed ? 'Try again' : submitLabel}
        </Button>
      </div>
    </footer>
  )
}
