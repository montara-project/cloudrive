import { EmptyState, ReactTable } from '@cloudrive/shared/block'
import { getTotal } from '@cloudrive/shared/constants'
import { usePaginationQuery } from '@cloudrive/shared/hooks'
import { axiosErrorMessage } from '@cloudrive/shared/lib'
import { Button } from '@cloudrive/shared/ui'
import { IconBuildingCommunity, IconPlus } from '@tabler/icons-react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useQueryState } from 'nuqs'
import { useEffect, useMemo, useState } from 'react'

import PageHeader, { outlinePill, pageShell } from '@/components/layout/page-header'
import { queries } from '@/lib/api/queries'

import { primary } from '../common/settings-form-dialog'
import TableSkeleton from '../common/table-skeleton'
import { OrganizationColumn } from './column'
import { AddOrganizationForm } from './form'

export default function OrganizationContent() {
  const [openAdd, setOpenAdd] = useState(false)

  const { offset, limit, pageIndex } = usePaginationQuery()
  const [, setPage] = useQueryState('page')
  const defaultQueryParams = useMemo(() => ({ offset, limit }), [offset, limit])

  const orgs = useQuery({
    ...queries.organizations.list(defaultQueryParams),
    // Keep the current page on screen while the next one loads.
    placeholderData: keepPreviousData,
  })

  const total = getTotal(orgs.data)
  const columns = OrganizationColumn()
  const rows = useMemo(() => orgs.data?.data ?? [], [orgs.data])

  // A page can run out of rows — its last one was deleted, or ?page= was hand-edited.
  // Step back to the last page that has data instead of showing "nothing yet" over a list.
  useEffect(() => {
    if (orgs.data && rows.length === 0 && total > 0 && pageIndex > 0) {
      void setPage(String(Math.ceil(total / limit) - 1))
    }
  }, [orgs.data, rows.length, total, pageIndex, limit, setPage])

  return (
    <div className={pageShell}>
      <PageHeader
        title="Organizations"
        description="Your organizations and teams."
        actions={
          <Button className={primary} onClick={() => setOpenAdd(true)}>
            <IconPlus className="size-4" /> New organization
          </Button>
        }
      />
      <section className="min-w-0 overflow-hidden rounded-[14px] border border-border bg-card">
        {orgs.isError && (
          <EmptyState
            icon={IconBuildingCommunity}
            title="Couldn't load organizations"
            description={axiosErrorMessage(orgs.error)}
            className="py-10"
            action={
              <Button variant="outline" className={outlinePill} onClick={() => void orgs.refetch()}>
                Try again
              </Button>
            }
          />
        )}
        {!orgs.isError && orgs.isPending && <TableSkeleton />}
        {!orgs.isError && !orgs.isPending && (
          <ReactTable
            total={total}
            data={rows}
            pageIndex={pageIndex}
            pageSize={limit}
            columns={columns}
            emptyMessage={
              <EmptyState
                icon={IconBuildingCommunity}
                title="No organizations yet"
                description="Create your first organization to share storage with your team."
                className="py-10"
              />
            }
          />
        )}

        <AddOrganizationForm open={openAdd} onOpenChange={setOpenAdd} />
      </section>
    </div>
  )
}
