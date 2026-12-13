import { axiosErrorMessage, toastAxiosError } from '@cloudrive/shared/lib'
import { Button, Input } from '@cloudrive/shared/ui'
import { IconBuildingCommunity, IconPlus } from '@tabler/icons-react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'

import type { Models } from '@/lib/api/models'

import { useSession } from '@/hooks/use-session'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'

import { OrganizationsDialogs } from './organizations-dialogs'
import {
  TOTAL_SEATS,
  buildSeats,
  roleLabel,
  seatPosition,
  Chair,
  type Seat,
} from './organizations-parts'
import { SeatEditor } from './organizations-seat-editor'

/**
 * Settings — Organizations (Redesign): the boardroom. Chairs are real
 * members + pending invitations (padded to 10 with open seats); clicking a
 * chair selects it for the editor below. Billing email, plan/seat purchase
 * and the activity log have no endpoints — shown as server-owned status,
 * activity derived from real created_at timestamps only.
 */
export default function OrganizationsBoard() {
  const { data: session } = useSession()
  const currentUserId = session?.user.id
  const { organization, organizations, orgId } = useWorkspaceContext()

  const members = useQuery(queries.organizations.members.list(orgId, { limit: 100 }))
  const invitations = useQuery(queries.organizations.invitations.list(orgId, { limit: 100 }))
  const updateOrg = useMutation(queries.organizations.update(orgId))
  const updateRole = useMutation(queries.organizations.members.update(orgId))
  const removeMember = useMutation(queries.organizations.members.remove(orgId))
  const invite = useMutation(queries.organizations.invitations.create(orgId))
  const deleteInvite = useMutation(queries.organizations.invitations.delete(orgId))

  const memberRows = members.data?.data ?? []
  const inviteRows = invitations.data?.data ?? []
  const pending = inviteRows.filter((i) => i.status === 'pending')

  const seats = buildSeats(memberRows, pending, currentUserId)
  const takenCount = memberRows.length + pending.length

  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const selected: Seat | undefined =
    seats.find((s) => s.key === selectedKey) ??
    seats.find((s) => s.kind === 'member' && s.role !== 'owner') ??
    seats[0]

  const [orgName, setOrgName] = useState<string | null>(null)
  const nameValue = orgName ?? organization?.name ?? ''

  const [inviteOpen, setInviteOpen] = useState(false)
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteRole, setInviteRole] = useState<'admin' | 'member'>('member')
  const [revoking, setRevoking] = useState<Models.OrganizationInvitation | null>(null)
  const [removing, setRemoving] = useState(false)

  const handleSaveOrg = async () => {
    if (!orgId || !nameValue.trim() || nameValue.trim() === organization?.name) return
    try {
      await updateOrg.mutateAsync({ name: nameValue.trim(), logo: organization?.logo ?? '' })
      toast.success('Organization saved')
    } catch (error) {
      toastAxiosError(error)
    }
  }

  const handleRole = async (role: string) => {
    if (selected?.kind !== 'member') return
    try {
      await updateRole.mutateAsync({ userId: selected.userId, role })
      toast.success('Role updated')
    } catch (error) {
      toastAxiosError(error)
    }
  }

  const handleRemove = async () => {
    if (selected?.kind !== 'member') return
    try {
      await removeMember.mutateAsync(selected.userId)
      toast.success('Seat freed')
      setRemoving(false)
      setSelectedKey(null)
    } catch (error) {
      toastAxiosError(error)
    }
  }

  const handleInvite = async () => {
    const email = inviteEmail.trim()
    if (!email) return
    try {
      await invite.mutateAsync({ email, role: inviteRole })
      toast.success(`Invitation sent to ${email}`)
      setInviteOpen(false)
      setInviteEmail('')
    } catch (error) {
      toastAxiosError(error)
    }
  }

  const handleRevokeInvite = async () => {
    if (!revoking) return
    try {
      await deleteInvite.mutateAsync(revoking.id)
      toast.success('Invitation revoked')
      setRevoking(null)
    } catch (error) {
      toastAxiosError(error)
    }
  }

  const logRows = [
    ...pending.map((inv) => ({
      date: inv.created_at,
      text: `${inv.invited_by === currentUserId ? 'You' : 'Someone'} invited ${inv.email} as ${inv.role === 'admin' ? 'Admin' : 'Member'}`,
    })),
    ...memberRows.map((m) => ({
      date: m.created_at,
      text: `Member joined as ${m.role}`,
    })),
  ]
    .sort((a, b) => +new Date(b.date) - +new Date(a.date))
    .slice(0, 3)

  if (members.isPending || invitations.isPending) {
    return (
      <div className="flex flex-col gap-5 pt-6 pb-8">
        <div className="rounded-2xl border border-border bg-card px-6 py-16 text-center">
          <span className="inline-block size-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        </div>
      </div>
    )
  }

  if (members.isError || invitations.isError) {
    return (
      <div className="flex flex-col gap-5 pt-6 pb-8">
        <div className="rounded-2xl border border-border bg-card px-6 py-16 text-center text-sm text-muted-foreground">
          Couldn&apos;t load this organization.{' '}
          {axiosErrorMessage(members.error ?? invitations.error)}
        </div>
      </div>
    )
  }

  return (
    <div className="flex w-full max-w-[1240px] flex-col gap-5 pt-6 pb-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1.5">
          <p className="text-xs text-muted-foreground">
            Settings&nbsp;&nbsp;/&nbsp;&nbsp;Storage &amp;
            Workspace&nbsp;&nbsp;/&nbsp;&nbsp;Organizations
          </p>
          <h2 className="font-nunito text-[26px] leading-[1.15] font-extrabold tracking-tight text-foreground">
            Organizations
          </h2>
          <p className="text-[13.5px] leading-relaxed text-muted-foreground">
            Membership, roles and billing for the {organization?.name ?? 'organization'}. Every
            chair is a paid seat.
          </p>
        </div>
        <span className="inline-flex shrink-0 items-center gap-2 rounded-full border border-border bg-card px-3.5 py-2 text-sm shadow-xs">
          <span className="font-bold">
            {takenCount} / {TOTAL_SEATS}
          </span>
          <span className="text-muted-foreground">seats taken · no plan on file</span>
        </span>
      </header>

      {organizations.length > 1 && (
        <p className="text-xs text-muted-foreground">
          Viewing {organization?.name}. Switch organizations from the rail on the left — this board
          shows the selected one.
        </p>
      )}

      {/* Boardroom */}
      <section className="@container bg-fine-grid-board overflow-hidden rounded-2xl border border-border p-6">
        <div className="relative mx-auto hidden aspect-[1192/492] w-full max-w-[1192px] @min-[760px]:block">
          <div
            className="absolute top-[28.46%] left-[23.15%] h-[36.59%] w-[53.69%] rounded-[90px] border border-[#c3ceda] shadow-[0_2px_10px_rgba(15,23,43,0.12)]"
            style={{ background: 'linear-gradient(105deg,#d7dfe9,#eef2f7 45%,#dde6ef)' }}
            aria-hidden="true"
          />
          <div
            className="absolute top-[28.46%] left-[23.15%] flex h-[36.59%] w-[53.69%] flex-col items-center justify-center gap-1 text-center"
            aria-hidden="true"
          >
            <p className="font-nunito text-[46px] leading-none font-extrabold tracking-tight text-[#33475f] dark:text-zinc-100">
              {organization?.name ?? 'Organization'}
            </p>
            <p className="font-geist-mono text-[11px] font-bold tracking-[1.5px] text-[#7d90a8]">
              NO PLAN · SEATS BY INVITATION ONLY
            </p>
          </div>

          {seats.map((seat, i) => {
            const pos = seatPosition(i, seats.length)
            const label = seatLabel(seat)
            return (
              <div key={seat.key}>
                <div
                  className="absolute"
                  style={{
                    left: `${pos.x}%`,
                    top: `${pos.y}%`,
                    transform: 'translate(-50%, -50%)',
                  }}
                >
                  <Chair
                    seat={seat}
                    selected={selected?.key === seat.key}
                    onSelect={(s) => setSelectedKey(s.key)}
                  />
                </div>
                <div
                  className={`absolute flex w-[150px] -translate-x-1/2 flex-col ${
                    pos.side === 'bottom'
                      ? 'items-center text-center'
                      : pos.side === 'left'
                        ? 'items-end text-right'
                        : pos.side === 'right'
                          ? 'items-start text-left'
                          : 'items-center text-center'
                  }`}
                  style={{
                    left: `${pos.x + (pos.side === 'left' ? -8.5 : pos.side === 'right' ? 8.5 : 0)}%`,
                    top:
                      pos.side === 'top'
                        ? `calc(${pos.y}% - 44px)`
                        : pos.side === 'bottom'
                          ? `calc(${pos.y}% + 44px)`
                          : `${pos.y}%`,
                    transform: `translate(-50%, ${pos.side === 'bottom' || pos.side === 'top' ? '0' : '-50%'}) translateY(${pos.side === 'top' ? '-100%' : '0'})`,
                  }}
                >
                  <span className="max-w-full truncate text-[12.5px] font-bold">{label.title}</span>
                  <span
                    className={`mt-[3px] inline-flex rounded-full px-[7px] py-px font-geist-mono text-[9.5px] font-bold ${label.roleClass}`}
                  >
                    {label.roleText}
                  </span>
                </div>
              </div>
            )
          })}
        </div>

        <div className="mx-auto grid w-full max-w-[640px] grid-cols-5 gap-4 @min-[760px]:hidden">
          {seats.map((seat) => (
            <div key={seat.key} className="flex flex-col items-center gap-1">
              <Chair
                seat={seat}
                selected={selected?.key === seat.key}
                onSelect={(s) => setSelectedKey(s.key)}
              />
              <span className="max-w-full truncate text-center text-[10px] font-bold">
                {seatLabel(seat).title}
              </span>
            </div>
          ))}
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
          {[
            ['bg-[#0f172b]', 'Owner'],
            ['bg-[#0078d4]', 'Admin'],
            ['bg-[#7cc0f5]', 'Member'],
            ['bg-[#f0a90e]', 'Invited'],
            ['bg-transparent border border-[#b6c0cc]', 'Open seat'],
          ].map(([dot, label]) => (
            <span key={label} className="inline-flex items-center gap-1.5">
              <span className={`size-2.5 rounded-full ${dot}`} aria-hidden="true" />
              {label}
            </span>
          ))}
          <span>
            · Open seats are set for Member, the default role. Click a chair to invite someone to
            it.
          </span>
        </div>
      </section>

      <div className="grid items-start gap-5 lg:grid-cols-[1fr_440px]">
        <SeatEditor
          selected={selected}
          seatNumber={(selected ? seats.indexOf(selected) : 0) + 1}
          memberJoined={
            selected?.kind === 'member'
              ? new Date(
                  memberRows.find((m) => m.user_id === selected.userId)?.created_at ?? ''
                ).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' })
              : undefined
          }
          pending={pending[0]}
          pendingSeatNumber={seats.findIndex((s) => s.kind === 'pending') + 1}
          logRows={logRows}
          onRoleChange={(role) => void handleRole(role)}
          onRemove={() => setRemoving(true)}
          onInvite={() => setInviteOpen(true)}
          onRevokeInvite={(inv) => setRevoking(inv)}
        />

        {/* The table */}
        <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-6 shadow-xs">
          <div className="flex flex-col gap-0.5">
            <h3 className="flex items-center gap-2 font-nunito text-[17px] font-bold">
              <IconBuildingCommunity className="size-4 text-primary" aria-hidden="true" />
              The table
            </h3>
            <p className="text-xs text-muted-foreground">
              Settings for {organization?.name ?? 'this organization'} as a whole
            </p>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="org-name" className="text-[13px] font-bold">
              Organization name
            </label>
            <Input
              id="org-name"
              value={nameValue}
              onChange={(e) => setOrgName(e.target.value)}
              className="h-10 rounded-[10px] shadow-xs"
            />
            <p className="text-[11.5px] text-muted-foreground">
              Engraved on the table, and shown on invoices and shared links.
            </p>
          </div>

          <div className="flex flex-col gap-1.5 opacity-70">
            <span className="text-[13px] font-bold">Billing email</span>
            <Input
              readOnly
              disabled
              value="—"
              className="h-10 rounded-[10px]"
              aria-label="Billing email not available"
            />
            <p className="text-[11.5px] text-muted-foreground">
              Receives invoices and payment notices. Billing isn&apos;t wired up yet.
            </p>
          </div>

          <div className="flex flex-col gap-1.5 opacity-70">
            <span className="text-[13px] font-bold">Default role for new members</span>
            <span className="flex gap-[3px] rounded-[10px] bg-muted/70 p-[3px]" aria-hidden="true">
              <span className="flex h-[34px] flex-1 items-center justify-center rounded-lg text-xs font-semibold text-muted-foreground">
                Admin
              </span>
              <span className="flex h-[34px] flex-1 items-center justify-center rounded-lg bg-white text-xs font-bold shadow-xs dark:bg-card">
                Member
              </span>
            </span>
            <p className="text-[11.5px] text-muted-foreground">
              Sets the place card on all open seats. Applied when someone joins.
            </p>
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-border pt-3.5 opacity-70">
            <div>
              <p className="text-[13px] font-bold">
                {TOTAL_SEATS} seats · {TOTAL_SEATS - takenCount} open
              </p>
              <p className="text-[11.5px] text-muted-foreground">No plan on file</p>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="h-[34px] rounded-full px-3 text-[13px] font-semibold"
              disabled
              title="Seat purchase arrives with billing"
            >
              <IconPlus className="size-3.5" aria-hidden="true" />
              Add chairs
            </Button>
          </div>
        </section>
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 text-[12.5px] leading-relaxed text-muted-foreground">
          Role changes take effect when you save
          {selected?.kind === 'member' && selected.role !== 'owner'
            ? '. The member gets an email about their new role.'
            : '.'}
        </p>
        <div className="flex shrink-0 items-center gap-2.5">
          <Button
            variant="outline"
            className="h-10 rounded-full px-[18px] text-sm font-semibold"
            disabled={!nameValue.trim() || nameValue.trim() === organization?.name}
            onClick={() => setOrgName(null)}
          >
            Cancel
          </Button>
          <Button
            className="h-10 rounded-full bg-primary px-[18px] text-sm font-semibold text-white hover:bg-primary/90 disabled:opacity-100 disabled:[background:#0078d4] dark:[background:#28a8ea]"
            disabled={
              !nameValue.trim() || nameValue.trim() === organization?.name || updateOrg.isPending
            }
            onClick={() => void handleSaveOrg()}
          >
            {updateOrg.isPending ? 'Saving…' : 'Save organization'}
          </Button>
        </div>
      </footer>

      <OrganizationsDialogs
        inviteOpen={inviteOpen}
        onInviteOpenChange={setInviteOpen}
        inviteEmail={inviteEmail}
        onInviteEmailChange={setInviteEmail}
        inviteRole={inviteRole}
        onInviteRoleChange={setInviteRole}
        invitePending={invite.isPending}
        onInvite={() => void handleInvite()}
        removing={removing}
        onRemovingChange={setRemoving}
        removingName={selected?.kind === 'member' ? selected.name : undefined}
        onRemoveConfirm={() => void handleRemove()}
        revoking={revoking}
        onRevokingChange={setRevoking}
        onRevokeConfirm={() => void handleRevokeInvite()}
      />
    </div>
  )
}

function seatLabel(seat: Seat): { title: string; roleText: string; roleClass: string } {
  if (seat.kind === 'member') {
    return {
      title: seat.isYou ? `${seat.name} (you)` : seat.name,
      roleText: roleLabel(seat.role),
      roleClass:
        seat.role === 'owner'
          ? 'bg-[#0f172b] text-white'
          : seat.role === 'admin'
            ? 'bg-primary text-white'
            : 'bg-[#e3f0fb] text-[#0060ab]',
    }
  }
  if (seat.kind === 'pending') {
    return {
      title: seat.email,
      roleText: 'PENDING',
      roleClass: 'bg-[#fff3d6] text-[#b45309] dark:bg-amber-950/60 dark:text-amber-300',
    }
  }
  return {
    title: 'Invite',
    roleText: `SEAT ${seat.number}`,
    roleClass: 'bg-transparent text-muted-foreground',
  }
}
