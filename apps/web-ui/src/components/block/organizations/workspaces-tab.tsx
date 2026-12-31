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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@cloudrive/shared/ui'
import { IconDotsVertical, IconFolders, IconPlus, IconTrash } from '@tabler/icons-react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'

import type { Models } from '@/lib/api/models'

import { AddWorkspaceForm } from '@/components/block/workspaces/form'
import { outlinePill } from '@/components/layout/page-header'
import { queries } from '@/lib/api/queries'

import { primary } from '../common/settings-form-dialog'
import TableLimitNote from '../common/table-limit-note'
import TableSkeleton from '../common/table-skeleton'

type ColumnType = ColumnDef<typeof features, Models.Workspace, unknown>

export default function WorkspacesTab({ orgId }: { orgId: string }) {
  const navigate = useNavigate()
  const workspaces = useQuery(
    queries.workspaces.list(orgId, { limit: 100, order_by: 'created_at', order: 'desc' })
  )
  const [creating, setCreating] = useState(false)
  const [deleting, setDeleting] = useState<Models.Workspace | null>(null)
  const del = useMutation(queries.workspaces.delete())

  const rows = workspaces.data?.data ?? []
  const total = workspaces.data?.metadata?.total ?? rows.length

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
        accessorKey: 'slug',
        header: 'Slug',
        cell: (info) => {
          const value = info.getValue() as string
          return <span className="text-muted-foreground">{value}</span>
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
          const w = row.original
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
                <Button variant="ghost" size="icon" className="size-8" aria-label="Row actions">
                  <IconDotsVertical className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  variant="destructive"
                  onClick={(e) => {
                    e.stopPropagation()
                    setDeleting(w)
                  }}
                >
                  <IconTrash className="size-4" /> Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )
        },
      },
    ]
  }, [])

  return (
    <SectionCardPanel
      icon={IconFolders}
      title="Workspaces"
      className="rounded-[14px]"
      toolbar={
        <Button className={primary} onClick={() => setCreating(true)}>
          <IconPlus className="size-4" /> New workspace
        </Button>
      }
    >
      {workspaces.isError && (
        <EmptyState
          icon={IconFolders}
          title="Couldn't load workspaces"
          description={axiosErrorMessage(workspaces.error)}
          className="py-10"
          action={
            <Button
              variant="outline"
              className={outlinePill}
              onClick={() => void workspaces.refetch()}
            >
              Try again
            </Button>
          }
        />
      )}
      {!workspaces.isError && workspaces.isPending && <TableSkeleton />}
      {!workspaces.isError && !workspaces.isPending && (
        <>
          <ReactTable
            columns={columns}
            data={rows}
            total={total}
            pageSize={100}
            pagination={false}
            emptyMessage={
              <EmptyState
                icon={IconFolders}
                title="No workspaces yet"
                description="Create a workspace in this organization."
                className="py-10"
              />
            }
            onRowClick={(w) => navigate({ to: '/workspaces/$wsId', params: { wsId: w.id } })}
          />
          <TableLimitNote shown={rows.length} total={total} />
        </>
      )}

      <AddWorkspaceForm orgId={orgId} open={creating} onOpenChange={setCreating} />

      <SimpleAlertDialog
        open={!!deleting}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Delete workspace"
        description={`Delete "${deleting?.name}"? Its storage accounts and S3 gateway config will be removed.`}
        confirmText="Delete"
        onConfirm={async () => {
          if (!deleting) return
          try {
            await del.mutateAsync(deleting.id)
            toast.success('Workspace deleted')
            setDeleting(null)
          } catch (error) {
            toastAxiosError(error)
          }
        }}
      />
    </SectionCardPanel>
  )
}
