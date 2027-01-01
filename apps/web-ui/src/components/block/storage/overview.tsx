import { ReactTable } from '@cloudrive/shared/block'
import { useIsMobile } from '@cloudrive/shared/hooks'
import { LoadingRows, Skeleton } from '@cloudrive/shared/ui'
import { IconSearch } from '@tabler/icons-react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, ChevronDown } from 'lucide-react'
import { parseAsString, parseAsStringLiteral, useQueryStates } from 'nuqs'
import { useEffect, useRef } from 'react'

import type { Models } from '@/lib/api/models'

import { PageEmpty, PageError } from '@/components/block/common/page-status'
import { queries } from '@/lib/api/queries'

import { columns } from './columns'
import { useRowActions } from './row-actions'
import SummaryStrip from './summary-strip'
import Toolbar, { statuses } from './toolbar'
import { useUsageRefresh } from './usage-refresh'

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
  ]).withDefault('used_bytes'),
  dir: parseAsStringLiteral(['asc', 'desc']).withDefault('desc'),
}

export default function StorageOverview({ wsId, syncAt }: { wsId: string; syncAt: number }) {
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

  const reset = () =>
    void set({ page: null, q: null, provider: null, status: null, sort: null, dir: null })
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {summary.data ? (
        <SummaryStrip
          data={summary.data}
          wsId={wsId}
          onStatus={(s) =>
            void set({ provider: null, q: null, status: statuses.find((v) => v === s), page: null })
          }
        />
      ) : summary.isError ? (
        <p role="alert">Summary unavailable</p>
      ) : (
        <Skeleton className="h-16" />
      )}
      <Toolbar
        summary={summary.data}
        total={total}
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
        <PageError
          message="Could not load accounts."
          retry={() => void result.refetch()}
          size="section"
        />
      ) : !result.data || providers.isLoading ? (
        <LoadingRows className="@container p-4" details count={5} label="Loading accounts…" />
      ) : (
        <section
          ref={accounts}
          aria-busy={result.isFetching}
          className="min-w-0 overflow-hidden rounded-[14px] border [&_tr:has([aria-expanded=true])]:bg-[#f3f8ff] dark:[&_tr:has([aria-expanded=true])]:bg-muted"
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
  const [, setPage] = useQueryStates(parsers)
  const pages = Math.ceil(total / limit)
  function changePage(next: number, size = limit) {
    void setPage({ page: String(next), pageSize: String(size) })
    if (mobile) scrollToAccounts()
  }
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
        pagination={false}
        stickyHeader={!mobile}
        tableClassName="table-fixed min-w-[17.5rem] md:min-w-[49rem]"
        columnSort={[{ id: sort, desc: dir === 'desc' }]}
        onSortChange={(next) => {
          if (next[0]) onSort(next[0].id, next[0].desc)
        }}
        emptyMessage={
          <PageEmpty icon={IconSearch} message="No matching accounts." size="section">
            <button className="text-primary" onClick={reset}>
              Reset filters
            </button>
          </PageEmpty>
        }
      />
      {total > 0 && (
        <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 border-t px-4 py-1.5 text-[13.5px] font-bold text-muted-foreground">
          <span className="mr-auto">
            {page * limit + 1}–{Math.min((page + 1) * limit, total)} of {total} account
            {total === 1 ? '' : 's'}
          </span>
          <label className="relative inline-flex items-center">
            <select
              className="h-9 cursor-pointer appearance-none pr-6"
              aria-label="Accounts per page"
              value={limit}
              onChange={(e) => changePage(0, Number(e.target.value))}
            >
              {[25, 50, 100].map((n) => (
                <option key={n} value={n}>
                  {n} per page
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-0" size={15} />
          </label>
          <div className="flex items-center">
            <span className="mr-1 border-l pl-3">
              Page {page + 1} of {pages}
            </span>
            <button
              aria-label="Previous page"
              className="grid size-7 max-sm:size-8 place-items-center rounded hover:bg-muted disabled:opacity-40"
              disabled={page === 0 || pending}
              onClick={() => changePage(page - 1)}
            >
              <ChevronLeft className="size-3.5" />
            </button>
            <button
              aria-label="Next page"
              className="grid size-7 max-sm:size-8 place-items-center rounded hover:bg-muted disabled:opacity-40"
              disabled={page + 1 >= pages || pending}
              onClick={() => changePage(page + 1)}
            >
              <ChevronRight className="size-3.5" />
            </button>
          </div>
        </div>
      )}
      {dialogs}
    </>
  )
}
