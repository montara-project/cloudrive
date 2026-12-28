import type { features } from '@cloudrive/shared/block'
import type { ColumnDef } from '@tanstack/react-table'

import {
  EmptyState,
  ReactTable,
  SimpleAlertDialog,
  SimpleDialog,
  StatusBadge,
} from '@cloudrive/shared/block'
import { useAppForm } from '@cloudrive/shared/hooks'
import { axiosErrorMessage, toastAxiosError } from '@cloudrive/shared/lib'
import { BusyLabel, Button, Field, Input } from '@cloudrive/shared/ui'
import { IconCopy, IconKey, IconPlus, IconTrash } from '@tabler/icons-react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'

import type { Models } from '@/lib/api/models'

import PageHeader from '@/components/layout/page-header'
import { queries } from '@/lib/api/queries'

import TableLimitNote from '../common/table-limit-note'
import TableSkeleton from '../common/table-skeleton'

type ColumnType = ColumnDef<typeof features, Models.S3Credential, unknown>

export default function CredentialsTab({
  wsId,
  description,
}: {
  wsId: string
  description?: string
}) {
  const credentials = useQuery(queries.s3.credentials.list(wsId, { limit: 100 }))
  const create = useMutation(queries.s3.credentials.create(wsId))
  const revoke = useMutation(queries.s3.credentials.revoke(wsId))

  const rows = credentials.data?.data ?? []
  const total = credentials.data?.metadata?.total ?? rows.length

  const [creating, setCreating] = useState(false)
  const [created, setCreated] = useState<Models.S3Credential | null>(null)
  const [revoking, setRevoking] = useState<Models.S3Credential | null>(null)
  const [isLoading, setIsLoading] = useState(false)

  const form = useAppForm({
    defaultValues: { label: '' },
    onSubmit: async ({ value }) => {
      setIsLoading(true)
      try {
        const cred = await create.mutateAsync(value.label ? { label: value.label } : {})
        setCreating(false)
        // secret_key is only present on this response — show it once.
        setCreated(cred.data)
      } catch (error) {
        toastAxiosError(error)
      } finally {
        setIsLoading(false)
      }
    },
  })

  const copy = async (text: string, label: string) => {
    await navigator.clipboard.writeText(text)
    toast.success(`${label} copied`)
  }

  const columns = useMemo<ColumnType[]>(() => {
    return [
      {
        accessorKey: 'access_key_id',
        header: 'Access key ID',
        cell: (info) => {
          const value = info.getValue() as string
          return <span className="font-mono text-base md:text-sm">{value}</span>
        },
      },
      {
        accessorKey: 'label',
        header: 'Label',
        cell: (info) => {
          const value = info.getValue() as string
          return <span className="text-muted-foreground">{value || '—'}</span>
        },
      },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => <StatusBadge value={row.original.status} />,
      },
      {
        accessorKey: 'last_used_at',
        header: 'Last used',
        cell: (info) => {
          const value = info.getValue() as string | null
          return (
            <span className="text-muted-foreground">
              {value ? new Date(value).toLocaleString() : 'Never'}
            </span>
          )
        },
      },
      {
        accessorKey: 'created_at',
        header: 'Created',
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
              aria-label="Revoke credential"
              onClick={() => setRevoking(row.original)}
            >
              <IconTrash className="size-4" />
            </Button>
          )
        },
      },
    ]
  }, [])

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <PageHeader
        title="Credentials"
        description={description}
        actions={
          <Button variant="primary" size="sm" onClick={() => setCreating(true)}>
            <IconPlus className="size-4" /> New credential
          </Button>
        }
      />
      <section className="min-w-0 overflow-hidden rounded-lg border bg-card">
        {credentials.isError && (
          <EmptyState
            icon={IconKey}
            title="Couldn't load credentials"
            description={axiosErrorMessage(credentials.error)}
            className="py-10"
            action={
              <Button variant="outline" onClick={() => void credentials.refetch()}>
                Try again
              </Button>
            }
          />
        )}
        {!credentials.isError && credentials.isPending && <TableSkeleton />}
        {!credentials.isError && !credentials.isPending && (
          <>
            <ReactTable
              columns={columns}
              data={rows}
              total={total}
              pageSize={100}
              pagination={false}
              emptyMessage={
                <EmptyState
                  icon={IconKey}
                  title="No S3 credentials yet"
                  description="Create one to access the gateway."
                  className="py-10"
                />
              }
            />
            <TableLimitNote shown={rows.length} total={total} />
          </>
        )}

        <SimpleDialog
          title="Create S3 credential"
          description="Generates an access key pair for the S3-compatible gateway."
          open={creating}
          onOpenChange={setCreating}
        >
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              form.handleSubmit()
            }}
          >
            <form.AppField
              name="label"
              children={(field) => (
                <field.TextField label="Label" placeholder="e.g. backup-script" />
              )}
            />
            <Field className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setCreating(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={isLoading}>
                {isLoading ? <BusyLabel>Creating…</BusyLabel> : 'Create'}
              </Button>
            </Field>
          </form>
        </SimpleDialog>

        <SimpleDialog
          title="Credential created"
          description="Copy the secret key now — it will not be shown again."
          open={!!created}
          onOpenChange={(open) => !open && setCreated(null)}
        >
          {created && (
            <div className="flex flex-col gap-3">
              <div>
                <p className="mb-1 text-xs font-medium text-muted-foreground">Access key ID</p>
                <div className="flex gap-2">
                  <Input
                    readOnly
                    value={created.access_key_id}
                    className="font-mono text-base md:text-sm"
                  />
                  <Button
                    variant="outline"
                    size="icon"
                    onClick={() => copy(created.access_key_id, 'Access key ID')}
                  >
                    <IconCopy className="size-4" />
                  </Button>
                </div>
              </div>
              {created.secret_key && (
                <div>
                  <p className="mb-1 text-xs font-medium text-muted-foreground">Secret key</p>
                  <div className="flex gap-2">
                    <Input
                      readOnly
                      value={created.secret_key}
                      className="font-mono text-base md:text-sm"
                    />
                    <Button
                      variant="outline"
                      size="icon"
                      onClick={() => copy(created.secret_key!, 'Secret key')}
                    >
                      <IconCopy className="size-4" />
                    </Button>
                  </div>
                </div>
              )}
              <Button variant="primary" onClick={() => setCreated(null)}>
                Done
              </Button>
            </div>
          )}
        </SimpleDialog>

        <SimpleAlertDialog
          open={!!revoking}
          onOpenChange={(open) => !open && setRevoking(null)}
          title="Revoke credential"
          description={`Revoke access key "${revoking?.access_key_id}"? Clients using it will lose access immediately.`}
          confirmText="Revoke"
          onConfirm={async () => {
            if (!revoking) return
            try {
              await revoke.mutateAsync(revoking.id)
              toast.success('Credential revoked')
              setRevoking(null)
            } catch (error) {
              toastAxiosError(error)
            }
          }}
        />
      </section>
    </div>
  )
}
