import type { features } from '@cloudrive/shared/block'
import type { BaseColumnProps } from '@cloudrive/shared/types'
import type { ColumnDef } from '@tanstack/react-table'

import { RowColumnAction } from '@cloudrive/shared/block'
import { SimpleAlertDialog } from '@cloudrive/shared/block'
import { toastAxiosError } from '@cloudrive/shared/lib'
import { Skeleton } from '@cloudrive/shared/ui'
import { useMutation } from '@tanstack/react-query'
import React, { useMemo, useState } from 'react'
import { toast } from 'sonner'

import type { Models } from '@/lib/api/models'

import { queries } from '@/lib/api/queries'

import { EditOrganizationForm } from './form'

type ColumnType = ColumnDef<typeof features, Models.Organization, unknown>

export function OrganizationColumn({ loading }: BaseColumnProps) {
  const columns = useMemo<ColumnType[]>(() => {
    return [
      {
        accessorKey: 'name',
        header: 'Name',
        cell: (info) => {
          const value = info.getValue() as string
          return loading ? <Skeleton className="h-5 w-full" /> : <span>{value}</span>
        },
      },
      {
        accessorKey: 'slug',
        header: 'Slug',
        cell: (info) => {
          const value = info.getValue() as string
          return loading ? <Skeleton className="h-5 w-full" /> : <span>{value}</span>
        },
      },
      {
        accessorKey: 'created_at',
        header: 'Created At',
        cell: (info) => {
          const value = info.getValue() as string
          return loading ? (
            <Skeleton className="h-5 w-full" />
          ) : (
            <span>{value ? new Date(value).toLocaleDateString() : '—'}</span>
          )
        },
      },
      {
        accessorKey: 'actions',
        header: 'Actions',
        cell: ({ row }) => {
          return loading ? (
            <Skeleton className="h-5 w-full" />
          ) : (
            <ActionCell record={row.original} />
          )
        },
        size: 50,
      },
    ]
  }, [loading])

  return columns
}

interface ActionCellProps {
  record: Models.Organization
}

function ActionCell({ record }: ActionCellProps) {
  const [openEdit, setOpenEdit] = useState(false)
  const [openDelete, setOpenDelete] = useState(false)

  const mutation = useMutation(queries.organizations.delete())

  const handleDelete = async () => {
    try {
      await mutation.mutateAsync(record.id)
      toast.success('Organization deleted')
    } catch (error) {
      toastAxiosError(error)
    }
  }

  return (
    <React.Fragment>
      <RowColumnAction onEdit={() => setOpenEdit(true)} onDelete={() => setOpenDelete(true)} />

      <SimpleAlertDialog
        title="Do you want to delete this chain?"
        description="This chain will be permanently deleted and cannot be undone."
        open={openDelete}
        onOpenChange={setOpenDelete}
        onConfirm={handleDelete}
        confirmText="Delete"
        variant="destructive"
      />

      <EditOrganizationForm open={openEdit} onOpenChange={setOpenEdit} record={record} />
    </React.Fragment>
  )
}
