import type { features } from '@cloudrive/shared/block'
import type { ColumnDef } from '@tanstack/react-table'

import {
  EmptyState,
  ReactTable,
  SectionCardPanel,
  SimpleAlertDialog,
} from '@cloudrive/shared/block'
import { axiosErrorMessage, toastAxiosError } from '@cloudrive/shared/lib'
import {
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@cloudrive/shared/ui'
import { IconArrowLeft, IconPlus, IconTrash, IconUsers } from '@tabler/icons-react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useNavigate } from '@tanstack/react-router'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'

import type { Models } from '@/lib/api/models'

import PageHeader from '@/components/layout/page-header'
import { queries } from '@/lib/api/queries'

import MemberDialog from '../common/member-dialog'
import RowDeleteMenu from '../common/row-delete-menu'
import TableLimitNote from '../common/table-limit-note'
import TableSkeleton from '../common/table-skeleton'
import { EditWorkspaceForm } from './form'

type ColumnType = ColumnDef<typeof features, Models.WorkspaceMember, unknown>

export default function WorkspaceDetailContent({ wsId }: { wsId: string }) {
  const navigate = useNavigate()

  const workspace = useQuery(queries.workspaces.get({ id: wsId }))
  const members = useQuery(queries.workspaces.members.list(wsId, { limit: 100 }))

  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [addingMember, setAddingMember] = useState(false)
  const [removing, setRemoving] = useState<Models.WorkspaceMember | null>(null)

  const del = useMutation(queries.workspaces.delete())
  const addMember = useMutation(queries.workspaces.members.add(wsId))
  const updateRole = useMutation(queries.workspaces.members.update(wsId))
  const removeMember = useMutation(queries.workspaces.members.remove(wsId))

  const rows = members.data?.data ?? []
  const total = members.data?.metadata?.total ?? rows.length

  const memberColumns = useMemo<ColumnType[]>(() => {
    return [
      {
        accessorKey: 'user_id',
        header: 'User',
        cell: (info) => {
          const value = info.getValue() as string
          return <span className="font-mono text-xs">{value}</span>
        },
      },
      {
        accessorKey: 'role',
        header: 'Role',
        cell: ({ row }) => {
          const m = row.original
          return (
            <Select
              value={m.role}
              onValueChange={async (role) => {
                try {
                  await updateRole.mutateAsync({ userId: m.user_id, role })
                  toast.success('Role updated')
                } catch (error) {
                  toastAxiosError(error)
                }
              }}
            >
              <SelectTrigger
                aria-label="Member role"
                size="sm"
                className="w-auto shrink-0 capitalize"
                onClick={(e) => e.stopPropagation()}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent onClick={(e) => e.stopPropagation()}>
                {['admin', 'member', 'viewer'].map((r) => (
                  <SelectItem className="capitalize" key={r} value={r}>
                    {r}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )
        },
      },
      {
        accessorKey: 'created_at',
        header: 'Joined',
        cell: (info) => {
          const value = info.getValue() as string
          return (
            <span className="text-muted-foreground">
              {value ? new Date(value).toLocaleDateString() : '—'}
            </span>
          )
        },
      },
      {
        id: 'actions',
        header: () => <span className="sr-only">Actions</span>,
        size: 50,
        meta: { cellClassName: 'w-12 text-right' },
        cell: ({ row }) => (
          <RowDeleteMenu label="Remove" onDelete={() => setRemoving(row.original)} />
        ),
      },
    ]
  }, [updateRole])

  if (workspace.isLoading) {
    return (
      <div className="flex flex-col gap-5">
        <PageHeader title="Workspace" />
        <div className="flex justify-center py-20">
          <span className="size-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        </div>
      </div>
    )
  }

  if (workspace.isError || !workspace.data) {
    return (
      <div className="flex flex-col gap-5">
        <PageHeader title="Workspace" />
        <div className="flex flex-col items-center gap-3 py-20 text-center">
          <p className="text-muted-foreground">Workspace not found or unavailable.</p>
          <Button
            variant="outline"
            onClick={() => navigate({ to: '/settings', search: { tab: 'workspaces' } })}
          >
            <IconArrowLeft className="size-4" /> Back to workspaces
          </Button>
        </div>
      </div>
    )
  }

  const ws = workspace.data.data

  const header = (
    <PageHeader
      title={ws.name}
      description={
        <>
          {ws.slug}
          {ws.description ? ` · ${ws.description}` : ''}
        </>
      }
      actions={
        <>
          <Button variant="ghost" size="icon" className="size-8" asChild>
            <Link aria-label="Back to workspaces" to="/settings" search={{ tab: 'workspaces' }}>
              <IconArrowLeft className="size-4" />
            </Link>
          </Button>

          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
              Edit
            </Button>
            <Button variant="destructive" size="sm" onClick={() => setDeleting(true)}>
              <IconTrash className="size-4" /> Delete
            </Button>
          </div>
        </>
      }
    />
  )

  return (
    <div className="flex flex-col gap-6">
      {header}

      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" asChild>
          <Link to="/storage" search={{ org: ws.organization_id, ws: ws.id }}>
            Storage accounts
          </Link>
        </Button>
        <Button variant="outline" size="sm" asChild>
          <Link to="/settings" search={{ tab: 's3', org: ws.organization_id, ws: ws.id }}>
            S3 gateway
          </Link>
        </Button>
      </div>

      <SectionCardPanel
        icon={IconUsers}
        title="Members"
        description="People with access to this workspace."
        toolbar={
          <Button variant="primary" size="sm" onClick={() => setAddingMember(true)}>
            <IconPlus className="size-4" /> Add member
          </Button>
        }
      >
        {members.isError && (
          <EmptyState
            icon={IconUsers}
            title="Couldn't load members"
            description={axiosErrorMessage(members.error)}
            className="py-10"
            action={
              <Button variant="outline" onClick={() => void members.refetch()}>
                Try again
              </Button>
            }
          />
        )}
        {!members.isError && members.isPending && <TableSkeleton />}
        {!members.isError && !members.isPending && (
          <>
            <ReactTable
              columns={memberColumns}
              data={rows}
              total={total}
              pageSize={100}
              pagination={false}
              emptyMessage={
                <EmptyState
                  icon={IconUsers}
                  title="No members yet"
                  description="Add people to give them access to this workspace."
                  className="py-10"
                />
              }
            />
            <TableLimitNote shown={rows.length} total={total} />
          </>
        )}
      </SectionCardPanel>

      <EditWorkspaceForm open={editing} onOpenChange={setEditing} record={ws} />

      <MemberDialog
        open={addingMember}
        onOpenChange={setAddingMember}
        title="Add member"
        roles={[
          { value: 'admin', label: 'Admin' },
          { value: 'member', label: 'Member' },
          { value: 'viewer', label: 'Viewer' },
        ]}
        onSubmit={(body) => addMember.mutateAsync(body)}
      />

      <SimpleAlertDialog
        open={deleting}
        onOpenChange={setDeleting}
        title="Delete workspace"
        description={`Delete "${ws.name}"? Its storage accounts and S3 gateway config will be removed.`}
        confirmText="Delete"
        onConfirm={async () => {
          try {
            await del.mutateAsync(wsId)
            toast.success('Workspace deleted')
            navigate({ to: '/settings', search: { tab: 'workspaces' } })
          } catch (error) {
            toastAxiosError(error)
          }
        }}
      />

      <SimpleAlertDialog
        open={!!removing}
        onOpenChange={(open) => !open && setRemoving(null)}
        title="Remove member"
        description="Remove this member from the workspace?"
        confirmText="Remove"
        onConfirm={async () => {
          if (!removing) return
          try {
            await removeMember.mutateAsync(removing.user_id)
            toast.success('Member removed')
            setRemoving(null)
          } catch (error) {
            toastAxiosError(error)
          }
        }}
      />
    </div>
  )
}
