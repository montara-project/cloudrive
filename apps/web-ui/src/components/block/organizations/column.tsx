import type { features } from '@cloudrive/shared/block'
import type { ColumnDef } from '@tanstack/react-table'

import { RowColumnAction, SimpleAlertDialog } from '@cloudrive/shared/block'
import { toastAxiosError } from '@cloudrive/shared/lib'
import { useMutation } from '@tanstack/react-query'
import React, { useMemo, useState } from 'react'
import { toast } from 'sonner'

import type { Models } from '@/lib/api/models'

import { queries } from '@/lib/api/queries'

import { EditOrganizationForm } from './form'

type ColumnType = ColumnDef<typeof features, Models.Organization, unknown>

export function OrganizationColumn() {
  const columns = useMemo<ColumnType[]>(() => {
    return [
      {
        accessorKey: 'name',
        header: 'Name',
        cell: (info) => {
          const value = info.getValue() as string
          return <span>{value}</span>
        },
      },
      {
        accessorKey: 'slug',
        header: 'Slug',
        cell: (info) => {
          const value = info.getValue() as string
          return <span>{value}</span>
        },
      },
      {
        accessorKey: 'created_at',
        header: 'Created At',
        cell: (info) => {
          const value = info.getValue() as string
          return <span>{value ? new Date(value).toLocaleDateString() : '—'}</span>
        },
      },
      {
        id: 'actions',
        header: () => <span className="sr-only">Actions</span>,
        meta: { headerClassName: 'w-12', cellClassName: 'text-right' },
        cell: ({ row }) => <ActionCell record={row.original} />,
      },
    ]
  }, [])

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
      <RowColumnAction
        noun="organization"
        name={record.name}
        onEdit={() => setOpenEdit(true)}
        onDelete={() => setOpenDelete(true)}
      />

      <SimpleAlertDialog
        title="Delete organization"
        description={`Delete "${record.name}"? Its workspaces and storage accounts will be removed. This cannot be undone.`}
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
