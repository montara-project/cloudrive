import { useAppForm } from '@cloudrive/shared/hooks'
import { toastAxiosError } from '@cloudrive/shared/lib'
import { Button, Input, Skeleton } from '@cloudrive/shared/ui'
import { useMutation, useQuery } from '@tanstack/react-query'
import { CreditCard, Mail, Pencil, UserPlus, UserCheck } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import type { Models } from '@/lib/api/models'

import { useSession } from '@/hooks/use-session'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'

import MemberDialog from '../common/member-dialog'
import { organizationDate, recentActivity } from '../organizations/directory'
import InvitationDialog from '../organizations/invitation-dialog'
import OrganizationDirectory from '../organizations/organization-directory'

const outline =
  'h-[42px] rounded-full border-border px-[18px] text-[14.5px] font-extrabold shadow-none'
const primary =
  'h-[42px] rounded-full bg-[#0078d4] px-[19px] text-[14.5px] font-extrabold text-white shadow-none hover:bg-[#0069bb]'
export default function OrganizationsBoard() {
  const { organization, isLoading } = useWorkspaceContext()
  if (!organization)
    return isLoading ? (
      <Skeleton className="h-60" />
    ) : (
      <p className="py-6">Select an organization to manage members.</p>
    )
  return <Board key={organization.id} organization={organization} />
}

function Board({ organization }: { organization: Models.Organization }) {
  const { data: session } = useSession()
  const user = session?.user
  const { id: orgId, name } = organization
  const members = useQuery(queries.organizations.members.all(orgId))
  const rows = (members.data?.data ?? [])
    .map((m) =>
      user && m.user_id === user.id && !m.display_name
        ? { ...m, display_name: [user.first_name, user.last_name].filter(Boolean).join(' ') }
        : m
    )
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
  const role = rows.find((m) => m.user_id === user?.id)?.role
  const manage = role === 'owner' || role === 'admin'
  const invitations = useQuery({
    ...queries.organizations.invitations.all(orgId),
    enabled: manage,
    retry: false,
  })
  const invites = manage && !invitations.isError ? (invitations.data?.data ?? []) : []
  const add = useMutation(queries.organizations.members.add(orgId))
  const [dialog, setDialog] = useState<'add' | 'invite'>()
  const activity = recentActivity(rows, invites, user?.id)

  return (
    <div className="@container min-w-0 font-nunito text-[15px] font-semibold text-[#14243d] [--border:#dfe8f2] [--input:#d5e3f4] [--muted-foreground:#526781] [--primary:#006dc5] dark:text-foreground dark:[--border:#304158] dark:[--input:#304158] dark:[--muted-foreground:#afc1db] dark:[--primary:#9addff]">
      <div className="mx-auto flex max-w-[1140px] flex-col gap-[28px] pt-2 pb-6 wrap-anywhere md:pt-[22px]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-[30px] leading-[42px] font-black tracking-tight">Organizations</h1>
            <p className="mt-[5px] text-[15.5px] leading-[22px] text-muted-foreground">
              Manage membership and invitations for {name}.
            </p>
          </div>
          {manage && (
            <div className="flex flex-wrap items-center gap-[12px] max-sm:w-full">
              <Button
                variant="outline"
                className={outline + ' max-sm:grow max-sm:px-3'}
                onClick={() => setDialog('add')}
              >
                <UserPlus />
                Add by user ID
              </Button>
              <Button
                className={primary + ' max-sm:grow max-sm:px-3'}
                onClick={() => setDialog('invite')}
              >
                <Mail />
                Invite member
              </Button>
            </div>
          )}
        </div>
        {members.isError ? (
          <p role="alert">
            Could not load members.{' '}
            <button className="text-primary" onClick={() => void members.refetch()}>
              Retry
            </button>
          </p>
        ) : members.isPending ? (
          <Skeleton className="h-64" />
        ) : (
          <>
            <OrganizationDirectory
              orgId={orgId}
              userId={user?.id}
              manage={manage}
              members={rows}
              invitations={invites}
              loading={invitations.isPending}
              retry={invitations.isError ? () => void invitations.refetch() : undefined}
            />
            <div className="grid min-w-0 gap-[24px] @3xl:grid-cols-[minmax(0,660fr)_minmax(0,456fr)]">
              <section>
                <h2 className="mb-[14px] text-[20px] leading-[28px] font-extrabold">
                  Recent activity
                </h2>
                <ul className="divide-y rounded-[14px] ring-1 ring-border ring-inset">
                  {activity.map((item) => {
                    const Icon = item.invite ? Mail : UserCheck
                    return (
                      <li
                        key={item.id}
                        className="grid min-h-[56px] grid-cols-[auto_1fr] items-center gap-x-[12px] gap-y-1 px-[19px] py-3 text-[14.5px] @xl:grid-cols-[auto_1fr_auto]"
                      >
                        <Icon size={16} className="text-muted-foreground" />
                        <span>{item.text}</span>
                        <time
                          className="col-start-2 text-[14px] text-muted-foreground @xl:col-auto"
                          dateTime={item.date}
                        >
                          {organizationDate(item.date)}
                        </time>
                      </li>
                    )
                  })}
                  {!activity.length && (
                    <li className="p-4 text-muted-foreground">No recent activity.</li>
                  )}
                </ul>
              </section>
              <OrganizationSettings organization={organization} manage={manage} />
            </div>
          </>
        )}
        {manage && dialog === 'invite' && (
          <InvitationDialog
            orgId={orgId}
            name={name}
            open
            onOpenChange={() => setDialog(undefined)}
          />
        )}
        {manage && dialog === 'add' && (
          <MemberDialog
            open
            onOpenChange={() => setDialog(undefined)}
            title="Add by user ID"
            roles={[
              { value: 'member', label: 'Member' },
              { value: 'admin', label: 'Admin' },
            ]}
            onSubmit={(body) => add.mutateAsync(body)}
          />
        )}
      </div>
    </div>
  )
}

function OrganizationSettings({
  organization,
  manage,
}: {
  organization: Models.Organization
  manage: boolean
}) {
  const [editing, setEditing] = useState(false)
  const update = useMutation(queries.organizations.update(organization.id))
  const form = useAppForm({
    defaultValues: { name: organization.name },
    onSubmit: async ({ value }) => {
      if (!value.name.trim() || value.name.trim() === organization.name) return
      try {
        await update.mutateAsync({ name: value.name.trim(), logo: organization.logo ?? '' })
        setEditing(false)
        toast.success('Organization saved')
      } catch (error) {
        toastAxiosError(error)
      }
    },
  })
  return (
    <section>
      <h2 className="mb-[14px] text-[20px] leading-[28px] font-extrabold">Organization settings</h2>
      <div className="divide-y rounded-[14px] ring-1 ring-border ring-inset">
        {manage && editing ? (
          <form
            className="flex flex-col gap-3 p-4"
            onSubmit={(e) => {
              e.preventDefault()
              void form.handleSubmit()
            }}
          >
            <form.Field name="name">
              {(field) => (
                <label htmlFor="org-name" className="flex flex-col gap-2">
                  Organization name
                  <Input
                    id="org-name"
                    required
                    autoFocus
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChange={(e) => field.handleChange(e.target.value)}
                    className="h-10 rounded-lg shadow-none"
                  />
                </label>
              )}
            </form.Field>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                className={outline}
                disabled={update.isPending}
                onClick={() => setEditing(false)}
              >
                Cancel
              </Button>
              <form.Subscribe selector={(state) => state.values.name.trim()}>
                {(next) => (
                  <Button
                    type="submit"
                    className={primary}
                    disabled={update.isPending || !next || next === organization.name}
                  >
                    {update.isPending ? 'Saving…' : 'Save'}
                  </Button>
                )}
              </form.Subscribe>
            </div>
          </form>
        ) : (
          <div className="flex min-h-[100px] flex-wrap items-center gap-[13px] px-[20px] py-4">
            <span
              className="grid size-[44px] shrink-0 place-items-center rounded-[12px] bg-[#0078d4] text-[20px] font-extrabold text-white"
              aria-hidden
            >
              {Array.from(organization.name)[0]?.toUpperCase()}
            </span>
            <div className="min-w-[110px] flex-1">
              <strong className="text-[17px] font-extrabold">{organization.name}</strong>
              <p className="text-[14px] text-muted-foreground">{organization.slug}</p>
            </div>
            {manage && (
              <Button
                variant="outline"
                className="h-[36px] rounded-full border-border px-[14px] text-[14px] font-extrabold shadow-none"
                onClick={() => {
                  form.reset({ name: organization.name })
                  setEditing(true)
                }}
              >
                <Pencil />
                Edit name
              </Button>
            )}
          </div>
        )}
        <p className="flex min-h-[68px] items-center gap-[10px] px-[20px] py-3 text-[14px] text-muted-foreground">
          <CreditCard size={17} className="shrink-0" />
          Billing is unavailable for this organization.
        </p>
      </div>
    </section>
  )
}
