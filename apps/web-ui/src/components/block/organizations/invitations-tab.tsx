import type { features } from '@cloudrive/shared/block'
import type { ColumnDef } from '@tanstack/react-table'

import {
  EmptyState,
  ReactTable,
  SectionCardPanel,
  SimpleAlertDialog,
  SimpleDialog,
  StatusBadge,
} from '@cloudrive/shared/block'
import { useAppForm } from '@cloudrive/shared/hooks'
import { axiosErrorMessage, toastAxiosError } from '@cloudrive/shared/lib'
import { BusyLabel, Button, Field, Input } from '@cloudrive/shared/ui'
import { IconMail, IconTrash } from '@tabler/icons-react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'

import type { Models } from '@/lib/api/models'

import {
  CreateInvitationSchema,
  type CreateInvitationDto,
} from '@/lib/api/dtos/organization/schema'
import { queries } from '@/lib/api/queries'

import TableLimitNote from '../common/table-limit-note'
import TableSkeleton from '../common/table-skeleton'

type ColumnType = ColumnDef<typeof features, Models.OrganizationInvitation, unknown>

function InvitationDialog({
  orgId,
  open,
  onOpenChange,
}: {
  orgId: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const create = useMutation(queries.organizations.invitations.create(orgId))
  const [isLoading, setIsLoading] = useState(false)

  const [link, setLink] = useState<{ url: string; sent: boolean } | null>(null)
  const form = useAppForm({
    defaultValues: {
      email: '',
      role: 'member' as 'admin' | 'member',
    } satisfies CreateInvitationDto,
    validators: {
      onSubmit: CreateInvitationSchema,
    },
    onSubmit: async ({ value }) => {
      setIsLoading(true)
      try {
        const result = await create.mutateAsync({ email: value.email, role: value.role })
        setLink({
          url: window.location.origin + '/invite#' + result.data.token,
          sent: result.data.email_sent,
        })
      } catch (error) {
        toastAxiosError(error)
      } finally {
        setIsLoading(false)
      }
    },
  })

  if (link)
    return (
      <SimpleDialog
        title="Invitation created"
        description={
          link.sent
            ? 'Email accepted for delivery.'
            : 'Email was not sent. Share this link directly.'
        }
        open={open}
        onOpenChange={onOpenChange}
      >
        <p className="text-sm">
          Only {form.state.values.email} can accept this link. It expires in seven days. Copy it
          before closing.
        </p>
        <Input
          readOnly
          aria-label="Invitation link"
          value={link.url}
          onFocus={(e) => e.target.select()}
        />
        <Button
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(link.url)
              toast.success('Link copied')
            } catch {
              toast.error('Select the link and copy it manually.')
            }
          }}
        >
          Copy link
        </Button>
      </SimpleDialog>
    )
  return (
    <SimpleDialog
      title="Invite member"
      description="Create a one-time link. Email delivery depends on server configuration."
      open={open}
      onOpenChange={onOpenChange}
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          form.handleSubmit()
        }}
      >
        <form.AppField
          name="email"
          children={(field) => (
            <field.TextField label="Email" placeholder="teammate@example.com" asterisk />
          )}
        />
        <form.AppField
          name="role"
          children={(field) => (
            <field.SelectField
              label="Role"
              options={[
                { label: 'Member', value: 'member' },
                { label: 'Admin', value: 'admin' },
              ]}
              asterisk
            />
          )}
        />
        <Field className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={isLoading}>
            {isLoading ? <BusyLabel>Creating…</BusyLabel> : 'Create invitation'}
          </Button>
        </Field>
      </form>
    </SimpleDialog>
  )
}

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
      toolbar={
        <Button
          variant="primary"
          size="sm"
          autoHeight
          className="max-w-full whitespace-normal"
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
            <Button variant="outline" onClick={() => void invitations.refetch()}>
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
