import { SimpleAlertDialog } from '@cloudrive/shared/block'
import { cn, toastAxiosError } from '@cloudrive/shared/lib'
import {
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@cloudrive/shared/ui'
import { IconArrowRight, IconInfoCircle, IconPencil, IconUserPlus } from '@tabler/icons-react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { toast } from 'sonner'

import type { Models } from '@/lib/api/models'

import { accountLabels } from '@/components/layout/account-labels'
import { queries } from '@/lib/api/queries'

import MemberDialog from '../common/member-dialog'
import RowDeleteMenu from '../common/row-delete-menu'
import { ProviderLogo } from '../manager/manager-account'
import { RenameWorkspace } from './workspaces-dialogs'
import { capacityPair, initialsFor } from './workspaces-parts'

const roles = [
  { value: 'member', label: 'Member' },
  { value: 'admin', label: 'Admin' },
  { value: 'viewer', label: 'Viewer' },
]
const colors = [
  'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200',
  'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200',
  'bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200',
  'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200',
]
const panelHead =
  'flex min-h-[46px] items-center gap-2 bg-[#f6f9fc] px-4 font-extrabold dark:bg-muted'
const action =
  'h-[38px] rounded-full border-border px-3.5 text-sm font-extrabold shadow-none max-md:h-11'

type Props = {
  workspace: Models.Workspace
  organization: string
  current: boolean
  manage: boolean
  user?: Models.User
  members: { data?: { data: Models.WorkspaceMember[] }; isError: boolean }
}
export function WorkspaceDetails({
  workspace,
  organization,
  current,
  manage,
  user,
  members,
}: Props) {
  const [renaming, setRenaming] = useState(false)
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState<Models.WorkspaceMember>()
  const add = useMutation(queries.workspaces.members.add(workspace.id))
  const remove = useMutation(queries.workspaces.members.remove(workspace.id))
  const update = useMutation(queries.workspaces.members.update(workspace.id))
  const people = members.data?.data ?? []
  const editable =
    manage || (!members.isError && people.some((m) => m.user_id === user?.id && m.role === 'admin'))
  const storage = useQuery(queries.storageAccounts.all(workspace.id))
  const providers = useQuery(queries.providers.list({ offset: 0, limit: 100 })).data?.data
  const accounts = storage.data?.data ?? []
  const labels = accountLabels(accounts, providers)
  const search = { org: workspace.organization_id, ws: workspace.id }
  const emailFor = (m: Models.WorkspaceMember) =>
    m.email || (m.user_id === user?.id ? user.email : '')
  const nameFor = (m: Models.WorkspaceMember) =>
    m.display_name ||
    (m.user_id === user?.id ? [user.first_name, user.last_name].filter(Boolean).join(' ') : '') ||
    emailFor(m) ||
    'Workspace member'
  const view = (
    <Link
      to="/storage"
      search={search}
      className="inline-flex items-center gap-2 font-extrabold text-primary hover:underline"
    >
      {accounts.length
        ? 'View all ' + accounts.length + ' accounts'
        : current
          ? 'Connect storage'
          : 'Switch to ' + workspace.name + ' to connect storage'}
      <IconArrowRight size={16} className="shrink-0" />
    </Link>
  )
  return (
    <>
      <div className="mt-7 mb-4 flex flex-wrap items-center gap-3">
        <h2 className="text-[21px] font-extrabold">{workspace.name}</h2>
        <span className="mr-auto text-sm text-muted-foreground">
          Created{' '}
          {new Date(workspace.created_at).toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          })}
        </span>
        <div className="flex flex-wrap gap-3">
          {manage && (
            <Button variant="outline" className={action} onClick={() => setRenaming(true)}>
              <IconPencil />
              Rename
            </Button>
          )}
          {editable && (
            <Button variant="outline" className={action} onClick={() => setAdding(true)}>
              <IconUserPlus />
              Add member
            </Button>
          )}
        </div>
      </div>
      <div className="grid gap-[22px] @min-[860px]:grid-cols-2">
        <section className="min-w-0 overflow-hidden rounded-[14px] border">
          <header className={panelHead}>
            <h3>Members</h3>
            {members.data && (
              <span className="rounded-md bg-slate-200/60 px-2 text-sm text-muted-foreground dark:bg-muted">
                {people.length}
              </span>
            )}
            <span className="mr-12 ml-auto text-sm font-semibold text-muted-foreground max-sm:mr-0">
              Workspace role
            </span>
          </header>
          {members.isError ? (
            <p role="alert" className="p-4">
              Members unavailable.
            </p>
          ) : !members.data ? (
            <p className="p-4">Loading members…</p>
          ) : (
            <>
              {people.map((m, i) => {
                const name = nameFor(m)
                const email = emailFor(m)
                const me = m.user_id === user?.id
                return (
                  <div
                    key={m.user_id}
                    className="flex min-h-[60px] flex-wrap items-center gap-2 border-t px-4 py-2"
                  >
                    <span
                      className={cn(
                        'grid size-9 place-items-center rounded-full text-sm font-extrabold',
                        colors[i % 4]
                      )}
                    >
                      {initialsFor(name)}
                    </span>
                    <span className="min-w-0 max-w-[48%]">
                      <span className="block truncate font-bold" title={name}>
                        {name}
                      </span>
                      {email && email !== name && (
                        <span
                          className="block truncate text-[13px] text-muted-foreground"
                          title={email}
                        >
                          {email}
                        </span>
                      )}
                    </span>
                    {me && (
                      <span className="rounded bg-sky-100 px-2 py-0.5 text-xs font-extrabold text-sky-800 dark:bg-sky-950 dark:text-sky-200">
                        You
                      </span>
                    )}
                    <div className="ml-auto flex items-center gap-2">
                      {editable ? (
                        <Select
                          value={m.role}
                          disabled={update.isPending}
                          onValueChange={(role) =>
                            update.mutate(
                              { userId: m.user_id, role },
                              {
                                onSuccess: () => toast.success('Role updated'),
                                onError: (e) => toastAxiosError(e),
                              }
                            )
                          }
                        >
                          <SelectTrigger
                            aria-label={'Workspace role for ' + name}
                            className="w-[126px] border-border shadow-none max-md:h-11"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {roles.map((r) => (
                              <SelectItem key={r.value} value={r.value}>
                                {r.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      ) : (
                        <span className="capitalize">{m.role}</span>
                      )}
                      {editable && (
                        <span className="w-10">
                          {!me && (
                            <RowDeleteMenu label="Remove member" onDelete={() => setRemoving(m)} />
                          )}
                        </span>
                      )}
                    </div>
                  </div>
                )
              })}
              {people.length <= 1 && (
                <p className="border-t px-4 py-8 text-sm text-muted-foreground">
                  {editable
                    ? 'Add people from ' +
                      organization +
                      ' by email address and choose their workspace roles.'
                    : people.length
                      ? 'Only one member in this workspace.'
                      : 'No members yet.'}
                </p>
              )}
            </>
          )}
        </section>
        <section className="flex min-w-0 flex-col overflow-hidden rounded-[14px] border">
          <header className={panelHead}>
            <h3>Storage accounts</h3>
            {accounts.length > 0 && (
              <span className="ml-auto text-sm font-semibold text-muted-foreground">
                Used / total
              </span>
            )}
          </header>
          {storage.isError ? (
            <p className="p-4" role="alert">
              Storage accounts unavailable.
            </p>
          ) : storage.isPending ? (
            <p className="p-4">Loading accounts…</p>
          ) : !accounts.length ? (
            <div className="flex min-h-[144px] flex-1 flex-col items-center justify-center gap-3 p-4 text-center">
              <strong>No storage accounts connected yet</strong>
              {view}
            </div>
          ) : (
            accounts.slice(0, 4).map((a) => {
              const provider = providers?.find((p) => p.id === a.provider_id)
              const usage = a.usage
              return (
                <div key={a.id} className="flex min-h-[60px] items-center gap-3 border-t px-4 py-2">
                  <ProviderLogo slug={provider?.slug ?? ''} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-bold">{labels.get(a.id)}</p>
                    <p className="truncate text-[13px] text-muted-foreground">
                      {a.account_email || provider?.name}
                    </p>
                  </div>
                  <span className="max-w-[45%] text-right font-bold">
                    {usage
                      ? (usage.partial ? '≥ ' : '') +
                        capacityPair(usage.used_bytes, usage.total_bytes)
                      : '—'}
                  </span>
                </div>
              )
            })
          )}
        </section>
      </div>
      {accounts.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <p className="flex gap-2 text-sm text-muted-foreground">
            <IconInfoCircle size={17} className="shrink-0" />
            Only accounts that report a storage limit count toward the workspace total.
          </p>
          {view}
        </div>
      )}
      {renaming && manage && (
        <RenameWorkspace workspace={workspace} close={() => setRenaming(false)} />
      )}
      {adding && editable && (
        <MemberDialog
          open
          title="Add member"
          onOpenChange={setAdding}
          roles={roles}
          onSubmit={(v) => add.mutateAsync(v).finally(add.reset)}
        />
      )}
      {removing && editable && (
        <SimpleAlertDialog
          open
          onOpenChange={(open) => {
            if (!open) setRemoving(undefined)
          }}
          title="Remove member?"
          description={nameFor(removing) + ' loses access to ' + workspace.name + ' immediately.'}
          variant="destructive"
          confirmText="Remove member"
          onConfirm={() =>
            remove.mutate(removing.user_id, {
              onSuccess: () => {
                setRemoving(undefined)
                toast.success('Member removed')
              },
              onError: (e) => toastAxiosError(e),
            })
          }
        />
      )}
    </>
  )
}
