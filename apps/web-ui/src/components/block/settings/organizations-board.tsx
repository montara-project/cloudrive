import { toastAxiosError } from '@cloudrive/shared/lib'
import { Button, Input } from '@cloudrive/shared/ui'
import { IconBuildingCommunity } from '@tabler/icons-react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'

import { useSession } from '@/hooks/use-session'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'

import InvitationsTab from '../organizations/invitations-tab'
import MembersTab from '../organizations/members-tab'

export default function OrganizationsBoard() {
  const { data: session } = useSession()
  const currentUserId = session?.user.id
  const { organization, organizations, orgId } = useWorkspaceContext()

  const members = useQuery(queries.organizations.members.list(orgId, { limit: 100 }))
  const invitations = useQuery(queries.organizations.invitations.list(orgId, { limit: 100 }))
  const updateOrg = useMutation(queries.organizations.update(orgId))
  const memberRows = members.data?.data ?? []
  const inviteRows = invitations.data?.data ?? []
  const pending = inviteRows.filter((i) => i.status === 'pending')

  const [orgName, setOrgName] = useState<string | null>(null)
  const nameValue = orgName ?? organization?.name ?? ''

  const handleSaveOrg = async () => {
    if (!orgId || !nameValue.trim() || nameValue.trim() === organization?.name) return
    try {
      await updateOrg.mutateAsync({ name: nameValue.trim(), logo: organization?.logo ?? '' })
      toast.success('Organization saved')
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

  if (!orgId) return <p className="py-6">Select an organization to manage members.</p>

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
            Manage membership and invitations for {organization?.name}. Billing is unavailable.
          </p>
        </div>
      </header>

      {organizations.length > 1 && (
        <p className="text-xs text-muted-foreground">
          Viewing {organization?.name}. Switch organizations from the rail on the left — this board
          shows the selected one.
        </p>
      )}

      <MembersTab key={orgId} orgId={orgId} />
      <InvitationsTab key={'invites-' + orgId} orgId={orgId} />
      {logRows.length > 0 && (
        <section className="rounded-2xl border bg-card p-6">
          <h3 className="font-bold">Recent joins and pending invitations</h3>
          <ul>
            {logRows.map((row, i) => (
              <li key={i}>
                {new Date(row.date).toLocaleDateString()} · {row.text}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-6 shadow-xs">
        <div className="flex flex-col gap-0.5">
          <h3 className="flex items-center gap-2 font-nunito text-[17px] font-bold">
            <IconBuildingCommunity className="size-4 text-primary" aria-hidden="true" />
            Organization settings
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
        </div>
      </section>

      <footer className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 text-[12.5px] leading-relaxed text-muted-foreground">
          Member changes are saved separately.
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
    </div>
  )
}
