import { toastAxiosError } from '@cloudrive/shared/lib'
import { BusyLabel, Button, Input } from '@cloudrive/shared/ui'
import { IconBuildingCommunity } from '@tabler/icons-react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'

import PageHeader from '@/components/layout/page-header'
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
    <div className="flex min-w-0 w-full max-w-[1240px] wrap-anywhere flex-col gap-5 pb-8">
      <PageHeader
        title="Organizations"
        breadcrumb={<>Settings / Storage &amp; Workspace / Organizations</>}
        description={
          <>Manage membership and invitations for {organization?.name}. Billing is unavailable.</>
        }
      />

      {organizations.length > 1 && (
        <p className="text-xs text-muted-foreground">
          Viewing {organization?.name}. Switch organizations from the rail on the left — this board
          shows the selected one.
        </p>
      )}

      <MembersTab key={orgId} orgId={orgId} />
      <InvitationsTab key={'invites-' + orgId} orgId={orgId} />
      {logRows.length > 0 && (
        <section className="rounded-2xl border bg-card p-3 sm:p-6">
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
      <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-3 sm:p-6 shadow-xs">
        <div className="flex flex-col gap-0.5">
          <h3 className="flex items-center gap-2 text-lg font-bold">
            <IconBuildingCommunity className="size-4 text-primary" aria-hidden="true" />
            Organization settings
          </h3>
          <p className="text-xs text-muted-foreground">
            Settings for {organization?.name ?? 'this organization'} as a whole
          </p>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="org-name" className="text-sm font-bold">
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
        <p className="min-w-0 text-sm leading-relaxed text-muted-foreground">
          Member changes are saved separately.
        </p>
        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant="outline"
            className="h-auto min-h-10 max-w-full whitespace-normal rounded-full px-[18px] text-sm font-semibold"
            disabled={!nameValue.trim() || nameValue.trim() === organization?.name}
            onClick={() => setOrgName(null)}
          >
            Cancel
          </Button>
          <Button
            className="h-auto min-h-10 max-w-full whitespace-normal rounded-full bg-primary px-[18px] text-sm font-semibold text-primary-foreground disabled:opacity-100"
            disabled={
              !nameValue.trim() || nameValue.trim() === organization?.name || updateOrg.isPending
            }
            onClick={() => void handleSaveOrg()}
          >
            {updateOrg.isPending ? <BusyLabel>Saving…</BusyLabel> : 'Save organization'}
          </Button>
        </div>
      </footer>
    </div>
  )
}
