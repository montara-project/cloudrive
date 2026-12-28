import type { features } from '@cloudrive/shared/block'
import type { ColumnDef } from '@tanstack/react-table'

import { EmptyState, ReactTable, SimpleAlertDialog, SimpleDialog } from '@cloudrive/shared/block'
import { useAppForm } from '@cloudrive/shared/hooks'
import { axiosErrorMessage, toastAxiosError } from '@cloudrive/shared/lib'
import { BusyLabel, Button, Field } from '@cloudrive/shared/ui'
import { IconBucket, IconPlus } from '@tabler/icons-react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'

import type { Models } from '@/lib/api/models'

import { AccountIdentity } from '@/components/layout/account-identity'
import PageHeader from '@/components/layout/page-header'
import { useAccountLinks } from '@/components/layout/use-account-links'
import { CreateS3BucketSchema } from '@/lib/api/dtos/s3/schema'
import { queries } from '@/lib/api/queries'

import RowDeleteMenu from '../common/row-delete-menu'
import TableLimitNote from '../common/table-limit-note'
import TableSkeleton from '../common/table-skeleton'

type ColumnType = ColumnDef<typeof features, Models.S3Bucket, unknown>

function BucketDialog({
  wsId,
  open,
  onOpenChange,
}: {
  wsId: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { links, loading } = useAccountLinks(wsId)
  const create = useMutation(queries.s3.buckets.create(wsId))
  const [isLoading, setIsLoading] = useState(false)

  const accountOptions = links
    .filter((a) => a.status === 'active')
    .map((a) => ({ label: a.label, value: a.id, original: a }))

  const form = useAppForm({
    defaultValues: {
      name: '',
      storage_account_id: '',
      root_prefix: '',
    },
    validators: {
      onSubmit: CreateS3BucketSchema,
    },
    onSubmit: async ({ value }) => {
      setIsLoading(true)
      try {
        await create.mutateAsync({
          name: value.name,
          storage_account_id: value.storage_account_id,
          ...(value.root_prefix ? { root_prefix: value.root_prefix } : {}),
        })
        toast.success('Bucket created')
        onOpenChange(false)
      } catch (error) {
        toastAxiosError(error)
      } finally {
        setIsLoading(false)
      }
    },
  })

  return (
    <SimpleDialog
      title="Create S3 bucket"
      description="Expose a prefix on a connected storage account through the S3 gateway."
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
          name="name"
          children={(field) => (
            <field.TextField label="Bucket name" placeholder="my-bucket" asterisk />
          )}
        />
        <form.AppField
          name="storage_account_id"
          children={(field) => (
            <field.SelectField
              label="Storage account"
              placeholder="Select account"
              options={accountOptions}
              loading={loading}
              itemRender={({ label, original }) => (
                <AccountIdentity
                  wrap
                  name={label}
                  brand={original?.brand}
                  slug={original?.slug}
                  provider={original?.providerName}
                />
              )}
              asterisk
            />
          )}
        />
        <form.AppField
          name="root_prefix"
          children={(field) => (
            <field.TextField label="Root prefix" placeholder="Optional, e.g. backups/" />
          )}
        />
        <Field className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={isLoading}>
            {isLoading ? <BusyLabel>Creating…</BusyLabel> : 'Create'}
          </Button>
        </Field>
      </form>
    </SimpleDialog>
  )
}

export default function BucketsTab({ wsId, description }: { wsId: string; description?: string }) {
  const buckets = useQuery(queries.s3.buckets.list(wsId, { limit: 100 }))
  const { links } = useAccountLinks(wsId)
  const del = useMutation(queries.s3.buckets.delete(wsId))

  const [creating, setCreating] = useState(false)
  const [deleting, setDeleting] = useState<Models.S3Bucket | null>(null)

  const rows = buckets.data?.data ?? []
  const total = buckets.data?.metadata?.total ?? rows.length

  const columns = useMemo<ColumnType[]>(() => {
    return [
      {
        accessorKey: 'name',
        header: 'Name',
        cell: (info) => {
          const value = info.getValue() as string
          return <span className="font-medium">{value}</span>
        },
      },
      {
        accessorKey: 'storage_account_id',
        header: 'Storage account',
        cell: ({ row }) => {
          const b = row.original
          const account = links.find((a) => a.id === b.storage_account_id)
          return account ? (
            <AccountIdentity
              wrap
              name={account.label}
              brand={account.brand}
              slug={account.slug}
              provider={account.providerName}
            />
          ) : (
            b.storage_account_id
          )
        },
      },
      {
        accessorKey: 'root_prefix',
        header: 'Root prefix',
        cell: (info) => {
          const value = info.getValue() as string
          return <span className="font-mono text-xs text-muted-foreground">{value || '/'}</span>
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
        cell: ({ row }) => (
          <RowDeleteMenu label="Delete" onDelete={() => setDeleting(row.original)} />
        ),
      },
    ]
  }, [links])

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <PageHeader
        title="Buckets"
        description={description}
        actions={
          <Button variant="primary" size="sm" onClick={() => setCreating(true)}>
            <IconPlus className="size-4" /> New bucket
          </Button>
        }
      />
      <section className="min-w-0 overflow-hidden rounded-lg border bg-card">
        {buckets.isError && (
          <EmptyState
            icon={IconBucket}
            title="Couldn't load buckets"
            description={axiosErrorMessage(buckets.error)}
            className="py-10"
            action={
              <Button variant="outline" onClick={() => void buckets.refetch()}>
                Try again
              </Button>
            }
          />
        )}
        {!buckets.isError && buckets.isPending && <TableSkeleton />}
        {!buckets.isError && !buckets.isPending && (
          <>
            <ReactTable
              columns={columns}
              data={rows}
              total={total}
              pageSize={100}
              pagination={false}
              emptyMessage={
                <EmptyState
                  icon={IconBucket}
                  title="No buckets yet"
                  description="Create a bucket to expose a storage prefix through the S3 gateway."
                  className="py-10"
                />
              }
            />
            <TableLimitNote shown={rows.length} total={total} />
          </>
        )}

        <BucketDialog wsId={wsId} open={creating} onOpenChange={setCreating} />

        <SimpleAlertDialog
          open={!!deleting}
          onOpenChange={(open) => !open && setDeleting(null)}
          title="Delete bucket"
          description={`Delete bucket "${deleting?.name}"? Data in the underlying storage account is not removed.`}
          confirmText="Delete"
          onConfirm={async () => {
            if (!deleting) return
            try {
              await del.mutateAsync(deleting.id)
              toast.success('Bucket deleted')
              setDeleting(null)
            } catch (error) {
              toastAxiosError(error)
            }
          }}
        />
      </section>
    </div>
  )
}
