import type { features } from '@cloudrive/shared/block'
import type { BaseColumnProps } from '@cloudrive/shared/types'
import type { ColumnDef } from '@tanstack/react-table'

import { RowColumnAction } from '@cloudrive/shared/block'
import { SimpleAlertDialog } from '@cloudrive/shared/block'
import { toastAxiosError } from '@cloudrive/shared/lib'
import { Skeleton } from '@cloudrive/shared/ui'
import { useMutation } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import React, { useMemo, useState } from 'react'
import { toast } from 'sonner'

import type { Models } from '@/lib/api/models'

import { queries } from '@/lib/api/queries'

import { EditWorkspaceForm } from './form'

type ColumnType = ColumnDef<typeof features, Models.Workspace, unknown>

export function WorkspaceColumn({ loading }: BaseColumnProps) {
  const columns = useMemo<ColumnType[]>(() => {
    return [
      {
        accessorKey: 'name',
        header: 'Name',
        cell: (info) => {
          const value = info.getValue() as string
          return loading ? <Skeleton className="h-5 w-full" /> : <span>{value}</span>
        },
        size: 120,
      },
      {
        accessorKey: 'slug',
        header: 'Slug',
        cell: (info) => {
          const value = info.getValue() as string
          return loading ? <Skeleton className="h-5 w-full" /> : <span>{value}</span>
        },
        size: 60,
      },
      {
        accessorKey: 'description',
        header: 'Description',
        cell: (info) => {
          const value = info.getValue() as string
          return loading ? (
            <Skeleton className="h-5 w-full" />
          ) : (
            <span className="line-clamp-1 max-w-64 text-muted-foreground">{value || '—'}</span>
          )
        },
        size: 120,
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
        size: 50,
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
  record: Models.Workspace
}

function ActionCell({ record }: ActionCellProps) {
  const navigate = useNavigate()
  const [openEdit, setOpenEdit] = useState(false)
  const [openDelete, setOpenDelete] = useState(false)

  const mutation = useMutation(queries.workspaces.delete())

  const handleDelete = async () => {
    try {
      await mutation.mutateAsync(record.id)
      toast.success('Workspace deleted')
    } catch (error) {
      toastAxiosError(error)
    }
  }

  return (
    <React.Fragment>
      <RowColumnAction
        onShow={() => navigate({ to: '/workspaces/$wsId', params: { wsId: record.id } })}
        onEdit={() => setOpenEdit(true)}
        onDelete={() => setOpenDelete(true)}
      />

      <SimpleAlertDialog
        title="Delete workspace"
        description={`Delete "${record.name}"? Its storage accounts and S3 gateway config will be removed.`}
        open={openDelete}
        onOpenChange={setOpenDelete}
        onConfirm={handleDelete}
        confirmText="Delete"
        variant="destructive"
      />

      <EditWorkspaceForm open={openEdit} onOpenChange={setOpenEdit} record={record} />
    </React.Fragment>
  )
}
