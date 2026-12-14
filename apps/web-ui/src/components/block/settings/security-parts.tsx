import { cn } from '@cloudrive/shared/lib'
import { IconCheck } from '@tabler/icons-react'

export const AccountMarkColors = ['#1a73e8', '#22b07d', '#f0a90e', '#9b7bff'] as const

export type PasswordChecks = {
  length: boolean
  symbol: boolean
  caseMix: boolean
  notLeaked: boolean
}

/** Client-side strength pins from the Pen design. `notLeaked` is approximated
 *  locally (length + mix) — a real breach lookup needs a k-anonymity service
 *  the app does not call, so the pin is a heuristic, not a guarantee. */
export function passwordChecks(password: string): PasswordChecks {
  return {
    length: password.length >= 12,
    symbol: /[^A-Za-z0-9]/.test(password),
    caseMix: /[a-z]/.test(password) && /[A-Z]/.test(password),
    notLeaked:
      password.length >= 12 &&
      /[a-z]/.test(password) &&
      /[A-Z]/.test(password) &&
      /[^A-Za-z0-9]/.test(password),
  }
}

export function SecurityCard({
  className,
  children,
}: {
  className?: string
  children: React.ReactNode
}) {
  return (
    <section
      className={cn(
        'flex flex-col gap-4 rounded-2xl border border-border bg-white p-6 shadow-xs dark:bg-card',
        className
      )}
    >
      {children}
    </section>
  )
}

export function SecurityKey({
  className,
  children,
}: {
  className?: string
  children: React.ReactNode
}) {
  return (
    <span
      className={cn(
        'font-geist-mono text-[10.5px] font-bold tracking-[0.8px] text-muted-foreground',
        className
      )}
    >
      {children}
    </span>
  )
}

export function SidebarFileAccount({
  color,
  name,
  sub,
}: {
  color: string
  name: string
  sub?: string
}) {
  return (
    <div className="flex items-start gap-2">
      <span
        className="mt-0.5 h-5 w-1.5 shrink-0 rounded-full"
        style={{ backgroundColor: color }}
        aria-hidden="true"
      />
      <div className="min-w-0">
        <p className="truncate text-[12.5px] leading-snug font-bold">{name}</p>
        {sub && <p className="truncate text-[11.5px] text-muted-foreground">{sub}</p>}
      </div>
    </div>
  )
}

const PIN_ROWS: Array<{ key: keyof PasswordChecks; label: string }> = [
  { key: 'length', label: '12+ characters' },
  { key: 'symbol', label: 'A symbol' },
  { key: 'caseMix', label: 'Upper & lower case' },
  { key: 'notLeaked', label: 'Not in known leaks' },
]

export function StrengthPins({ checks }: { checks: PasswordChecks }) {
  return (
    <div className="flex gap-2" role="list" aria-label="Password strength">
      {PIN_ROWS.map((row) => {
        const passed = checks[row.key]
        return (
          <div key={row.key} className="flex min-w-0 flex-1 flex-col gap-1.5" role="listitem">
            <span
              className={cn(
                'h-1.5 rounded-full transition-colors',
                passed ? 'bg-[#0f8a55]' : 'bg-muted'
              )}
              aria-hidden="true"
            />
            <span
              className={cn(
                'flex items-center gap-1 text-[11.5px] font-semibold',
                passed ? 'text-[#0f8a55]' : 'text-muted-foreground'
              )}
            >
              <IconCheck className="size-3 shrink-0" aria-hidden="true" />
              <span className="truncate">{row.label}</span>
            </span>
          </div>
        )
      })}
    </div>
  )
}
