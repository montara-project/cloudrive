import {
  Button,
  Input,
  Select,
  SelectContent,
  SelectTrigger,
  SelectValue,
  SelectItem,
} from '@cloudrive/shared/ui'
import { IconRefresh } from '@tabler/icons-react'
import { useQueryState } from 'nuqs'
import { useState } from 'react'

import PageHeader from '@/components/layout/page-header'
import { useSyncMonitor, type SyncMonitor } from '@/hooks/use-sync-monitor'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { useSyncHistory } from '@/lib/api/queries/sync'

import IndexStorage from './index-storage'
import { accountPage, filterAccounts, statuses } from './sync-model'
import { AccountRow } from './sync-row'
import { Timestamp } from './timestamp'

export default function SyncContent() {
  const { wsId, orgId, workspace, isLoading } = useWorkspaceContext()
  const [ws] = useQueryState('ws')
  const [org] = useQueryState('org')
  const [account, setAccount] = useQueryState('account')
  const available = wsId && (!ws || ws === wsId) && (!org || org === orgId)
  return (
    <div className="flex min-w-0 flex-col gap-4 text-sm wrap-anywhere">
      <PageHeader
        title="Sync & Indexing"
        description={
          available
            ? `In ${workspace?.name}, each active account counts the files it can see. A shared file can appear in several accounts.`
            : undefined
        }
      />
      {isLoading ? (
        <p>Loading workspace…</p>
      ) : !available ? (
        <p>Workspace unavailable. Select a workspace to view sync activity.</p>
      ) : (
        <Monitor
          key={wsId}
          wsId={wsId}
          orgId={orgId}
          account={account || null}
          clear={() => void setAccount(null)}
        />
      )}
    </div>
  )
}

function Monitor({
  wsId,
  orgId,
  account,
  clear,
}: {
  wsId: string
  orgId: string
  account: string | null
  clear: () => void
}) {
  const monitor = useSyncMonitor(wsId)
  if (monitor.isPending) return <p>Loading sync status…</p>
  if (!monitor.data)
    return (
      <div role="alert">
        Sync status unavailable.{' '}
        <Button variant="outline" onClick={() => void monitor.refetch()}>
          Try again
        </Button>
      </div>
    )
  const { accounts } = monitor.data
  const selected = accounts.find((a) => a.account_id === account)
  return (
    <>
      {monitor.isError && (
        <p role="status">Could not refresh sync status. Showing the last update.</p>
      )}
      <dl className="grid grid-cols-2 gap-3 rounded-xl border bg-card p-4 sm:grid-cols-4 xl:grid-cols-8">
        {Object.entries({
          Files: accounts.reduce((sum, a) => sum + a.files, 0),
          Accounts: accounts.length,
          ...Object.fromEntries(
            Object.entries(statuses).map(([status, label]) => [
              label,
              accounts.filter((a) => a.status === status).length,
            ])
          ),
        }).map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums">{value.toLocaleString()}</dd>
          </div>
        ))}
      </dl>
      {monitor.data.can_manage && !account && <IndexStorage wsId={wsId} />}
      {account && (
        <div>
          <Button variant="outline" onClick={clear}>
            All accounts
          </Button>
        </div>
      )}
      {account && !selected ? (
        <p>This account is unavailable in this workspace.</p>
      ) : (
        <Activity
          key={account}
          orgId={orgId}
          wsId={wsId}
          account={account}
          data={monitor.data}
          refresh={() => void monitor.refetch()}
        />
      )}
    </>
  )
}

type ActivityProps = {
  wsId: string
  orgId: string
  account: string | null
  data: SyncMonitor
  refresh: () => void
}

function Activity({ wsId, orgId, account, data, refresh }: ActivityProps) {
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const [historyPage, setHistoryPage] = useState(1)
  const history = useSyncHistory(wsId, account, historyPage, data.accounts)
  const filtered = account
    ? data.accounts.filter((a) => a.account_id === account)
    : filterAccounts(data.accounts, search, status)
  const { current, pages, rows } = accountPage(filtered, page)
  return (
    <>
      <section className="@container space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-auto text-lg font-semibold">
            {account ? 'Account details' : 'Accounts'}
          </h2>
          {!account && (
            <>
              <Input
                type="search"
                aria-label="Search accounts"
                placeholder="Search accounts"
                className="h-9 w-full min-w-0 text-base @lg:w-52 @lg:text-sm"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value)
                  setPage(1)
                }}
              />
              <Select
                value={status || 'all'}
                onValueChange={(value) => {
                  setStatus(value === 'all' ? '' : value)
                  setPage(1)
                }}
              >
                <SelectTrigger aria-label="Filter by status" className="w-full @lg:w-44">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All statuses</SelectItem>
                  {Object.entries(statuses).map(([key, label]) => (
                    <SelectItem key={key} value={key}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </>
          )}
        </div>
        {!data.can_manage && (
          <p className="text-muted-foreground">
            Only organization owners and admins can manage syncing.
          </p>
        )}
        {rows.length ? (
          <div className="rounded-xl border">
            <table className="block w-full text-left [&_tbody]:block [&_thead]:block [&_tr]:grid [&_tr]:grid-cols-[minmax(0,1fr)_6rem] @md:[&_tr]:grid-cols-[minmax(0,1fr)_6rem_5rem] @2xl:[&_tr]:grid-cols-[minmax(0,1fr)_6rem_5rem_11rem] [&_tr]:items-center">
              <thead className="text-xs text-muted-foreground">
                <tr>
                  <th className="p-3">Account</th>
                  <th>Status</th>
                  <th className="hidden w-20 @md:table-cell">Files</th>
                  <th className="hidden w-44 @2xl:table-cell">Last updated</th>
                </tr>
              </thead>
              {rows.map((a) => (
                <AccountRow
                  key={a.account_id}
                  item={a}
                  orgId={orgId}
                  wsId={wsId}
                  focused={!!account}
                  refresh={refresh}
                  canManage={data.can_manage}
                  sources={data.sources?.filter((s) => s.account_id === a.account_id) ?? []}
                />
              ))}
            </table>
          </div>
        ) : (
          <p>
            {data.accounts.length
              ? 'No matching accounts.'
              : 'No active accounts in this workspace.'}
          </p>
        )}
        <Pager name="accounts" current={current} pages={pages} change={setPage} />
      </section>
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Activity history</h2>
          <Button
            variant="outline"
            disabled={history.isFetching}
            onClick={() => {
              refresh()
              void history.refetch()
            }}
          >
            <IconRefresh />
            Refresh
          </Button>
        </div>
        {history.isPending ? (
          <p>Loading history…</p>
        ) : history.isError ? (
          <p role="alert">Could not load activity history. Try refreshing.</p>
        ) : (
          <>
            {history.data.data.length ? (
              <ol className="divide-y rounded-xl border">
                {history.data.data.map((event, index) => (
                  <li key={index} className="flex flex-wrap items-center justify-between gap-2 p-3">
                    <div>
                      <strong className="capitalize">{event.action}</strong> ·{' '}
                      {data.accounts.find((a) => a.account_id === event.account_id)?.account_name ||
                        event.account_id}
                      {event.reason && (
                        <p className="text-muted-foreground">{event.reason.replaceAll('_', ' ')}</p>
                      )}
                    </div>
                    <Timestamp value={event.created_at} />
                  </li>
                ))}
              </ol>
            ) : (
              <p>No activity yet.</p>
            )}
            <Pager
              name="events"
              current={historyPage}
              pages={Math.ceil(history.data.metadata.total / 20)}
              change={setHistoryPage}
            />
          </>
        )}
      </section>
    </>
  )
}

function Pager({
  name,
  current,
  pages,
  change,
}: {
  name: string
  current: number
  pages: number
  change: (page: number) => void
}) {
  if (pages <= 1 && current === 1) return null
  return (
    <nav aria-label={name} className="flex flex-wrap items-center justify-end gap-2">
      <Button
        variant="outline"
        aria-label={`Previous ${name}`}
        disabled={current === 1}
        onClick={() => change(current - 1)}
      >
        Previous
      </Button>
      <span>
        {current} / {Math.max(current, pages)}
      </span>
      <Button
        variant="outline"
        aria-label={`Next ${name}`}
        disabled={current >= pages}
        onClick={() => change(current + 1)}
      >
        Next
      </Button>
    </nav>
  )
}
