import { ReactTable } from '@cloudrive/shared/block'
import { useIsMobile } from '@cloudrive/shared/hooks'
import { LoadingRows, Skeleton, Button } from '@cloudrive/shared/ui'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@cloudrive/shared/ui'
import { IconCloudUp, IconPlugConnected } from '@tabler/icons-react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { parseAsString, parseAsStringLiteral, useQueryStates } from 'nuqs'
import { useEffect, useRef } from 'react'

import type { Models } from '@/lib/api/models'

import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'

import { columns } from './columns'
import { useRowActions } from './row-actions'
import SummaryStrip from './summary-strip'
import Toolbar, { statuses } from './toolbar'
import { useUsageRefresh } from './usage-refresh'

type Props = { onConnect: () => void; syncAt?: number }
const parsers = {
  page: parseAsString.withDefault('0'),
  pageSize: parseAsString.withDefault('25'),
  q: parseAsString.withDefault(''),
  provider: parseAsString.withDefault(''),
  status: parseAsStringLiteral(statuses),
  sort: parseAsStringLiteral([
    'display_name',
    'provider',
    'status',
    'used_bytes',
    'free_bytes',
    'checked_at',
    'created_at',
  ]).withDefault('created_at'),
  dir: parseAsStringLiteral(['asc', 'desc']).withDefault('desc'),
}

export default function StorageOverview({ onConnect, syncAt }: Props) {
  const { wsId } = useWorkspaceContext()
  if (!wsId) {
    return (
      <Empty className="rounded-2xl border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <IconCloudUp />
          </EmptyMedia>
          <EmptyTitle>No workspace selected</EmptyTitle>
          <EmptyDescription>
            Pick a workspace in the sidebar to manage its storage accounts.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }

  return <WorkspaceStorage syncAt={syncAt} key={wsId} wsId={wsId} onConnect={onConnect} />
}

function WorkspaceStorage({ wsId, onConnect, syncAt = 0 }: Props & { wsId: string }) {
  const accounts = useRef<HTMLElement>(null)
  const [state, set] = useQueryStates(parsers)
  const { q, provider, status, sort, dir } = state
  const page = Number.isSafeInteger(+state.page) && +state.page >= 0 ? +state.page : 0
  const limit = [25, 50, 100].includes(+state.pageSize) ? +state.pageSize : 25
  const params = {
    offset: page * limit,
    limit,
    q: q.trim().slice(0, 100) || undefined,
    provider_id: provider || undefined,
    status: status ?? undefined,
    order_by: sort,
    order: dir,
  }
  const summary = useQuery(queries.storageAccounts.summary(wsId))
  const providers = useQuery(queries.providers.list({ offset: 0, limit: 100 }))
  const result = useQuery({
    ...queries.storageAccounts.list(wsId, params),
    placeholderData: keepPreviousData,
  })
  const rows = result.data?.data ?? []
  const total = result.data?.metadata?.total ?? rows.length
  useEffect(() => {
    if (!result.isPlaceholderData && total > 0 && !rows.length && page > 0)
      void set({ page: String(Math.ceil(total / limit) - 1) })
    else if (limit !== +state.pageSize) void set({ pageSize: null, page: null })
  }, [result.isPlaceholderData, total, rows.length, page, limit, set, state.pageSize])

  if (summary.data?.accounts_total === 0) {
    return (
      <Empty className="rounded-2xl border border-dashed max-md:p-5">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <IconCloudUp />
          </EmptyMedia>
          <EmptyTitle>No accounts connected yet</EmptyTitle>
          <EmptyDescription>
            Connect your first cloud provider to see its usage here.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button variant="primary" className="rounded-full" onClick={onConnect}>
            <IconPlugConnected className="size-4" /> Connect account
          </Button>
        </EmptyContent>
      </Empty>
    )
  }

  const reset = () =>
    void set({ page: null, q: null, provider: null, status: null, sort: null, dir: null })
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {summary.data ? (
        <SummaryStrip
          data={summary.data}
          onStatus={(s) => void set({ status: statuses.find((v) => v === s), page: null })}
        />
      ) : summary.isError ? (
        <p role="alert">Summary unavailable</p>
      ) : (
        <Skeleton className="h-16" />
      )}
      <Toolbar
        summary={summary.data}
        providers={providers.data?.data ?? []}
        filters={state}
        change={(filters) =>
          void set({
            ...filters,
            status:
              filters.status === undefined
                ? status
                : (statuses.find((v) => v === filters.status) ?? null),
            page: null,
          })
        }
        reset={reset}
      />
      {result.isError ? (
        <p role="alert">
          Could not load accounts. <button onClick={() => void result.refetch()}>Retry</button>
        </p>
      ) : !result.data || providers.isLoading ? (
        <LoadingRows className="@container p-4" details count={5} label="Loading accounts…" />
      ) : (
        <section
          ref={accounts}
          aria-busy={result.isFetching}
          className="min-w-0 overflow-hidden rounded-lg border"
        >
          <Accounts
            key={result.isPlaceholderData ? 'loading' : JSON.stringify(params)}
            scrollToAccounts={() => {
              const table = accounts.current
              const main = table?.closest('#app-main')
              if (table && main) {
                main.scrollBy(
                  0,
                  table.getBoundingClientRect().top - main.getBoundingClientRect().top
                )
              }
            }}
            wsId={wsId}
            rows={rows}
            syncAt={syncAt}
            providers={providers.data?.data ?? []}
            pending={result.isPlaceholderData}
            page={page}
            limit={limit}
            total={total}
            sort={sort}
            dir={dir}
            onSort={(id, desc) =>
              void set({ sort: parsers.sort.parse(id), dir: desc ? 'desc' : 'asc', page: null })
            }
            reset={reset}
          />
        </section>
      )}
    </div>
  )
}

function Accounts({
  syncAt,
  wsId,
  rows,
  providers,
  pending,
  page,
  limit,
  total,
  sort,
  dir,
  onSort,
  scrollToAccounts,
  reset,
}: {
  wsId: string
  syncAt: number
  rows: Models.StorageAccount[]
  providers: Models.Provider[]
  pending: boolean
  page: number
  limit: number
  total: number
  sort: string
  dir: string
  onSort: (id: string, desc: boolean) => void
  scrollToAccounts: () => void
  reset: () => void
}) {
  const mobile = useIsMobile()
  // On mobile the page owns vertical scrolling, including pagination resets.
  const resetScroll = mobile ? scrollToAccounts : undefined
  const refresh = useUsageRefresh(wsId, pending ? [] : rows, providers, syncAt)
  const workspace = useQuery(queries.storageAccounts.all(wsId))
  const { menu, dialogs } = useRowActions(wsId, refresh)
  return (
    <>
      <ReactTable
        data={rows}
        columns={columns(rows, providers, menu, workspace.data?.data)}
        total={total}
        pageIndex={page}
        pageSize={limit}
        pageSizes={[25, 50, 100]}
        stickyHeader={!mobile}
        onPageChange={resetScroll}
        onPageSizeChange={resetScroll}
        tableClassName="table-fixed min-w-[17.5rem] md:min-w-[49rem]"
        columnSort={[{ id: sort, desc: dir === 'desc' }]}
        onSortChange={(next) => {
          if (next[0]) onSort(next[0].id, next[0].desc)
        }}
        emptyMessage={
          <div className="py-10 text-center text-sm">
            No matching accounts.{' '}
            <button className="text-primary" onClick={reset}>
              Reset filters
            </button>
          </div>
        }
      />
      {dialogs}
    </>
  )
}
