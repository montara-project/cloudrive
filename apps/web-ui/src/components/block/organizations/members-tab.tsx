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
import { IconPlus, IconTrash, IconUsers } from '@tabler/icons-react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'

import type { Models } from '@/lib/api/models'

import { queries } from '@/lib/api/queries'

import MemberDialog from '../common/member-dialog'
import TableLimitNote from '../common/table-limit-note'
import TableSkeleton from '../common/table-skeleton'

type ColumnType = ColumnDef<typeof features, Models.OrganizationMember, unknown>

export default function MembersTab({ orgId }: { orgId: string }) {
  const members = useQuery(queries.organizations.members.list(orgId, { limit: 100 }))
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState<Models.OrganizationMember | null>(null)
  const add = useMutation(queries.organizations.members.add(orgId))
  const updateRole = useMutation(queries.organizations.members.update(orgId))
  const remove = useMutation(queries.organizations.members.remove(orgId))

  const rows = members.data?.data ?? []
  const total = members.data?.metadata?.total ?? rows.length

  const columns = useMemo<ColumnType[]>(() => {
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
                className="w-auto shrink-0 whitespace-nowrap capitalize"
                onClick={(e) => e.stopPropagation()}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent onClick={(e) => e.stopPropagation()}>
                {['owner', 'admin', 'member'].map((r) => (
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
        cell: ({ row }) => {
          return (
            <Button
              variant="ghost"
              size="icon"
              className="size-8 text-destructive"
              aria-label="Remove member"
              onClick={() => setRemoving(row.original)}
            >
              <IconTrash className="size-4" />
            </Button>
          )
        },
      },
    ]
  }, [updateRole])

  return (
    <SectionCardPanel
      icon={IconUsers}
      title="Members"
      toolbar={
        <Button
          variant="primary"
          size="sm"
          autoHeight
          className="max-w-full whitespace-normal max-sm:gap-[6px] max-sm:px-[6px]"
          onClick={() => setAdding(true)}
        >
          <IconPlus className="size-4 max-sm:size-[16px]" /> Add member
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
            columns={columns}
            data={rows}
            total={total}
            pageSize={100}
            pagination={false}
            emptyMessage={
              <EmptyState
                icon={IconUsers}
                title="No members yet"
                description="Invite a teammate to join this organization."
                className="py-10"
              />
            }
          />
          <TableLimitNote shown={rows.length} total={total} />
        </>
      )}

      <MemberDialog
        open={adding}
        onOpenChange={setAdding}
        title="Add member"
        roles={[
          { value: 'admin', label: 'Admin' },
          { value: 'member', label: 'Member' },
        ]}
        onSubmit={(body) => add.mutateAsync(body)}
      />

      <SimpleAlertDialog
        open={!!removing}
        onOpenChange={(open) => !open && setRemoving(null)}
        title="Remove member"
        description="Remove this member from the organization? They lose access to all workspaces."
        confirmText="Remove"
        onConfirm={async () => {
          if (!removing) return
          try {
            await remove.mutateAsync(removing.user_id)
            toast.success('Member removed')
            setRemoving(null)
          } catch (error) {
            toastAxiosError(error)
          }
        }}
      />
    </SectionCardPanel>
  )
}
