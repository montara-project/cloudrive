import { Button } from '@cloudrive/shared/ui'
import { IconMail, IconPlus, IconUserMinus } from '@tabler/icons-react'

import type { Models } from '@/lib/api/models'

import { ROLE_ORDER, roleDotClass, type Seat } from './organizations-parts'

export function SeatEditor({
  selected,
  seatNumber,
  memberJoined,
  pending,
  pendingSeatNumber,
  logRows,
  onRoleChange,
  onRemove,
  onInvite,
  onRevokeInvite,
}: {
  selected?: Seat
  seatNumber: number
  memberJoined?: string
  pending?: Models.OrganizationInvitation
  pendingSeatNumber: number
  logRows: Array<{ date: string; text: string }>
  onRoleChange: (role: string) => void
  onRemove: () => void
  onInvite: () => void
  onRevokeInvite: (inv: Models.OrganizationInvitation) => void
}) {
  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-6 shadow-xs">
      {selected?.kind === 'member' ? (
        <>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3.5">
              <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-primary text-[15px] font-bold text-white">
                {selected.initials}
              </span>
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="truncate font-nunito text-[17px] font-bold">
                    {selected.name}
                  </span>
                  <span className="font-geist-mono text-[10px] tracking-wide text-muted-foreground">
                    SEAT {seatNumber}
                  </span>
                </p>
                <p className="truncate text-[12.5px] text-muted-foreground">
                  {memberJoined ? `joined ${memberJoined} · ${selected.role}` : selected.role}
                </p>
              </div>
            </div>
            {selected.role !== 'owner' && (
              <Button
                variant="outline"
                size="sm"
                className="h-[34px] shrink-0 rounded-full border-[#f5c2c2] px-3 text-[13px] font-semibold text-[#c02626] hover:text-[#c02626]"
                onClick={onRemove}
              >
                <IconUserMinus className="size-3.5" aria-hidden="true" />
                Free this seat
              </Button>
            )}
          </div>

          <div className="flex flex-col gap-2.5">
            <p className="font-geist-mono text-[11px] font-bold tracking-[0.8px] text-muted-foreground">
              ROLE AT THE TABLE
            </p>
            <div
              className="flex gap-1 rounded-xl bg-muted/70 p-1"
              role="radiogroup"
              aria-label="Role at the table"
            >
              {ROLE_ORDER.map((role) => {
                const active = selected.role === role
                const disabled = role === 'owner' && selected.role !== 'owner'
                return (
                  <button
                    key={role}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    disabled={disabled}
                    onClick={() => onRoleChange(role)}
                    className={`flex flex-1 cursor-pointer flex-col gap-0.5 rounded-[10px] px-3 py-2 text-left disabled:cursor-not-allowed disabled:opacity-50 ${
                      active
                        ? 'border-[1.5px] border-primary bg-white shadow-xs dark:bg-card'
                        : 'border-[1.5px] border-transparent hover:bg-white/60 dark:hover:bg-card/60'
                    }`}
                  >
                    <span
                      className={`flex items-center gap-1.5 text-[12.5px] font-bold ${active ? 'text-[#0060ab] dark:text-primary' : ''}`}
                    >
                      <span
                        className={`size-2 rounded-full ${roleDotClass(role)}`}
                        aria-hidden="true"
                      />
                      {role === 'owner' ? 'Owner' : role === 'admin' ? 'Admin' : 'Member'}
                    </span>
                    <span className="text-[10.5px] text-muted-foreground">
                      {role === 'owner'
                        ? 'Billing, plan and everything below'
                        : role === 'admin'
                          ? 'People, roles and storage accounts'
                          : 'Their workspaces and shares'}
                    </span>
                  </button>
                )
              })}
            </div>
            <p className="text-xs text-muted-foreground">
              Only the owner can hand over ownership. Role changes keep this member&apos;s
              workspaces whatever their role here.
            </p>
          </div>
        </>
      ) : selected?.kind === 'pending' ? (
        <>
          <div className="flex items-center gap-3.5">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-full border-2 border-dashed border-[#f0a90e] bg-[#fff7e6] text-[#b45309] dark:bg-amber-950/30">
              <IconMail className="size-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="truncate font-nunito text-[17px] font-bold">{selected.email}</p>
              <p className="text-[12.5px] text-muted-foreground">SEAT {seatNumber} · PENDING</p>
            </div>
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Invited {new Date(selected.createdAt).toLocaleDateString()} as{' '}
            {selected.role === 'admin' ? 'Admin' : 'Member'} · the link expires{' '}
            {new Date(selected.expiresAt).toLocaleDateString()}
          </p>
        </>
      ) : (
        <>
          <div className="flex items-center gap-3.5">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-full border-2 border-dashed border-[#b6c0cc] text-muted-foreground">
              <IconPlus className="size-5" aria-hidden="true" />
            </span>
            <div>
              <p className="font-nunito text-[17px] font-bold">
                Seat {selected?.kind === 'empty' ? selected.number : ''} is open
              </p>
              <p className="text-[12.5px] text-muted-foreground">No one sits here yet.</p>
            </div>
          </div>
          <Button className="h-10 w-fit rounded-full px-5 text-sm font-semibold" onClick={onInvite}>
            <IconPlus className="size-4" aria-hidden="true" />
            Invite to this seat
          </Button>
        </>
      )}

      {pending && (
        <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-[#fde4a8] bg-[#fffbeb] p-3 dark:border-amber-900/60 dark:bg-amber-950/30">
          <IconMail className="size-4 shrink-0 text-[#b45309]" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-bold">
              Seat {pendingSeatNumber} is held for {pending.email}
            </p>
            <p className="text-[11.5px] text-muted-foreground">
              Invited {new Date(pending.created_at).toLocaleDateString()} as {pending.role} · the
              link expires {new Date(pending.expires_at).toLocaleDateString()}
            </p>
          </div>
          <span
            className="shrink-0 text-[11px] text-muted-foreground"
            title="Resend arrives with a resend endpoint"
          >
            Resend unavailable
          </span>
          <button
            type="button"
            className="shrink-0 cursor-pointer text-[12.5px] font-bold text-[#c02626] hover:underline"
            onClick={() => onRevokeInvite(pending)}
          >
            Revoke
          </button>
        </div>
      )}

      <div className="flex flex-col gap-2 border-t border-border pt-4">
        <p className="font-geist-mono text-[11px] font-bold tracking-[0.8px] text-muted-foreground">
          RECENTLY AT THE TABLE
        </p>
        {logRows.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            No activity yet — joins and invitations appear here.
          </p>
        ) : (
          logRows.map((row, i) => (
            <p key={i} className="flex items-baseline gap-3 text-[12.5px]">
              <span className="w-[52px] shrink-0 font-geist-mono text-[11.5px] text-muted-foreground">
                {new Date(row.date).toLocaleDateString('en-US', {
                  day: 'numeric',
                  month: 'short',
                })}
              </span>
              <span className="min-w-0">{row.text}</span>
            </p>
          ))
        )}
      </div>
    </section>
  )
}
