import type { features } from '@cloudrive/shared/block'
import type { ColumnDef } from '@tanstack/react-table'

import {
  EmptyState,
  ReactTable,
  SectionCardPanel,
  SimpleAlertDialog,
  StatusBadge,
} from '@cloudrive/shared/block'
import { axiosErrorMessage, toastAxiosError } from '@cloudrive/shared/lib'
import { Button } from '@cloudrive/shared/ui'
import { IconMail, IconTrash } from '@tabler/icons-react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'

import type { Models } from '@/lib/api/models'

import { outlinePill } from '@/components/layout/page-header'
import { queries } from '@/lib/api/queries'

import { primary } from '../common/settings-form-dialog'
import TableLimitNote from '../common/table-limit-note'
import TableSkeleton from '../common/table-skeleton'
import InvitationDialog from './invitation-dialog'

type ColumnType = ColumnDef<typeof features, Models.OrganizationInvitation, unknown>

export default function InvitationsTab({ orgId }: { orgId: string }) {
  const invitations = useQuery(
    queries.organizations.invitations.list(orgId, {
      limit: 100,
      order_by: 'created_at',
      order: 'desc',
    })
  )
  const [creating, setCreating] = useState(false)
  const [revoking, setRevoking] = useState<Models.OrganizationInvitation | null>(null)
  const del = useMutation(queries.organizations.invitations.delete(orgId))

  const rows = invitations.data?.data ?? []
  const total = invitations.data?.metadata?.total ?? rows.length

  const columns = useMemo<ColumnType[]>(() => {
    return [
      {
        accessorKey: 'email',
        header: 'Email',
        cell: (info) => {
          const value = info.getValue() as string
          return <span className="font-medium">{value}</span>
        },
      },
      {
        accessorKey: 'role',
        header: 'Role',
        cell: (info) => {
          const value = info.getValue() as string
          return <span className="capitalize">{value}</span>
        },
      },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => <StatusBadge value={row.original.status} />,
      },
      {
        accessorKey: 'expires_at',
        header: 'Expires',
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
          const i = row.original
          return i.status === 'pending' ? (
            <Button
              variant="ghost"
              size="icon"
              className="size-8 text-destructive"
              aria-label={`Revoke invitation for ${i.email}`}
              onClick={() => setRevoking(i)}
            >
              <IconTrash className="size-4" />
            </Button>
          ) : null
        },
      },
    ]
  }, [])

  return (
    <SectionCardPanel
      icon={IconMail}
      title="Invitations"
      className="rounded-[14px]"
      toolbar={
        <Button
          className={primary + ' max-w-full whitespace-normal'}
          onClick={() => setCreating(true)}
        >
          <IconMail className="size-4" /> Invite member
        </Button>
      }
    >
      {invitations.isError && (
        <EmptyState
          icon={IconMail}
          title="Couldn't load invitations"
          description={axiosErrorMessage(invitations.error)}
          className="py-10"
          action={
            <Button
              variant="outline"
              className={outlinePill}
              onClick={() => void invitations.refetch()}
            >
              Try again
            </Button>
          }
        />
      )}
      {!invitations.isError && invitations.isPending && <TableSkeleton />}
      {!invitations.isError && !invitations.isPending && (
        <>
          <ReactTable
            columns={columns}
            data={rows}
            total={total}
            pageSize={100}
            pagination={false}
            emptyMessage={
              <EmptyState
                icon={IconMail}
                title="No invitations yet"
                description="Invite a teammate by email to add them to this organization."
                className="py-10"
              />
            }
          />
          <TableLimitNote shown={rows.length} total={total} />
        </>
      )}

      {creating && <InvitationDialog orgId={orgId} open onOpenChange={setCreating} />}

      <SimpleAlertDialog
        open={!!revoking}
        onOpenChange={(open) => !open && setRevoking(null)}
        title="Revoke invitation"
        description={`Revoke the invitation for ${revoking?.email}?`}
        confirmText="Revoke"
        onConfirm={async () => {
          if (!revoking) return
          try {
            await del.mutateAsync(revoking.id)
            toast.success('Invitation revoked')
            setRevoking(null)
          } catch (error) {
            toastAxiosError(error)
          }
        }}
      />
    </SectionCardPanel>
  )
}
