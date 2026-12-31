import { EmptyState, ReactTable } from '@cloudrive/shared/block'
import { getTotal } from '@cloudrive/shared/constants'
import { usePaginationQuery } from '@cloudrive/shared/hooks'
import { axiosErrorMessage } from '@cloudrive/shared/lib'
import { Button } from '@cloudrive/shared/ui'
import { IconFolders, IconPlus } from '@tabler/icons-react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useQueryState } from 'nuqs'
import { useEffect, useMemo, useState } from 'react'

import PageHeader, { outlinePill, pageShell } from '@/components/layout/page-header'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'

import { primary } from '../common/settings-form-dialog'
import TableSkeleton from '../common/table-skeleton'
import { WorkspaceColumn } from './column'
import { AddWorkspaceForm } from './form'

export default function WorkspaceContent() {
  const [openAdd, setOpenAdd] = useState(false)
  const { organization, orgId } = useWorkspaceContext()

  const { offset, limit, pageIndex } = usePaginationQuery()
  const [, setPage] = useQueryState('page')
  const defaultQueryParams = useMemo(() => ({ offset, limit }), [offset, limit])

  const ws = useQuery({
    ...queries.workspaces.list(orgId, defaultQueryParams),
    // Keep the current page on screen while the next one loads.
    placeholderData: keepPreviousData,
  })

  const total = getTotal(ws.data)
  const columns = WorkspaceColumn()
  const rows = useMemo(() => ws.data?.data ?? [], [ws.data])

  // A page can run out of rows — its last one was deleted, or ?page= was hand-edited.
  // Step back to the last page that has data instead of showing "nothing yet" over a list.
  useEffect(() => {
    if (ws.data && rows.length === 0 && total > 0 && pageIndex > 0) {
      void setPage(String(Math.ceil(total / limit) - 1))
    }
  }, [ws.data, rows.length, total, pageIndex, limit, setPage])

  return (
    <div className={pageShell}>
      <PageHeader
        title="Workspaces"
        description={
          organization
            ? `Workspaces inside ${organization.name}.`
            : 'Workspaces inside the selected organization.'
        }
        actions={
          <Button className={primary} disabled={!orgId} onClick={() => setOpenAdd(true)}>
            <IconPlus className="size-4" /> New workspace
          </Button>
        }
      />
      <section className="min-w-0 overflow-hidden rounded-[14px] border border-border bg-card">
        {!orgId ? (
          <p className="py-10 text-center text-sm text-muted-foreground">
            Pick an organization in the sidebar, or{' '}
            <Link to="/settings/organizations" className="text-primary hover:underline">
              create your first one
            </Link>
            .
          </p>
        ) : (
          <>
            {ws.isError && (
              <EmptyState
                icon={IconFolders}
                title="Couldn't load workspaces"
                description={axiosErrorMessage(ws.error)}
                className="py-10"
                action={
                  <Button
                    variant="outline"
                    className={outlinePill}
                    onClick={() => void ws.refetch()}
                  >
                    Try again
                  </Button>
                }
              />
            )}
            {!ws.isError && ws.isPending && <TableSkeleton />}
            {!ws.isError && !ws.isPending && (
              <ReactTable
                total={total}
                data={rows}
                pageIndex={pageIndex}
                pageSize={limit}
                columns={columns}
                emptyMessage={
                  <EmptyState
                    icon={IconFolders}
                    title="No workspaces yet"
                    description="Create a workspace to start organizing storage accounts."
                    className="py-10"
                  />
                }
              />
            )}
          </>
        )}

        {orgId && <AddWorkspaceForm open={openAdd} onOpenChange={setOpenAdd} orgId={orgId} />}
      </section>
    </div>
  )
}
