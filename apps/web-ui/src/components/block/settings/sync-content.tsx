import {
  Button,
  Input,
  Select,
  SelectContent,
  SelectTrigger,
  SelectValue,
  SelectItem,
} from '@cloudrive/shared/ui'
import {
  IconRefresh,
  IconHistory,
  IconDatabase,
  IconPlug,
  IconSearch,
  IconCircleCheck,
  IconAlertCircle,
  IconCloud,
} from '@tabler/icons-react'
import { useQueryState } from 'nuqs'
import { useState } from 'react'

import setup from '@/assets/storage-setup.webp'
import { PageEmpty, PageError, PageLoading } from '@/components/block/common/page-status'
import { useSyncMonitor, type SyncMonitor } from '@/hooks/use-sync-monitor'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { useSyncHistory } from '@/lib/api/queries/sync'

import { ConnectionDialog } from '../storage/connection-dialog'
import IndexStorage from './index-storage'
import { accountPage, filterAccounts, statuses } from './sync-model'
import { AccountRow, colors } from './sync-row'
import { Timestamp } from './timestamp'

const messages: Record<string, string> = {
  indexed: 'Indexing completed',
  indexing: 'Indexing started',
  failed: 'Sync failed',
  paused: 'Sync paused',
  sync: 'Sync requested',
  reindex: 'Reindex requested',
  resume: 'Resume requested',
  pause: 'Pause requested',
  retry: 'Retry requested',
  warning: 'Sync warning',
}

export default function SyncContent() {
  const { wsId, orgId, workspace, isLoading } = useWorkspaceContext()
  const [ws] = useQueryState('ws')
  const [org] = useQueryState('org')
  const [account, setAccount] = useQueryState('account')
  const available = wsId && (!ws || ws === wsId) && (!org || org === orgId)
  return (
    <div className="@container font-nunito text-[15px] font-semibold text-[#14243d] [--muted-foreground:#465f7c] [--border:#dfe8f2] [--primary:#006dc5] dark:text-[#eff5ff] dark:[--muted-foreground:#afc1db] dark:[--border:#304158] dark:[--primary:#9addff]">
      <div className="mx-auto max-w-[1140px] space-y-6 pt-2 pb-3 wrap-anywhere md:pt-[22px]">
        {isLoading ? (
          <PageLoading label="Loading workspace…" />
        ) : !available ? (
          <PageEmpty message="Workspace unavailable. Select a workspace to view sync activity." />
        ) : (
          <Monitor
            key={wsId}
            name={workspace?.name || 'this workspace'}
            wsId={wsId}
            orgId={orgId}
            account={account || null}
            clear={() => void setAccount(null)}
          />
        )}
      </div>
    </div>
  )
}

function Monitor({
  name,
  wsId,
  orgId,
  account,
  clear,
}: {
  name: string
  wsId: string
  orgId: string
  account: string | null
  clear: () => void
}) {
  const monitor = useSyncMonitor(wsId)
  if (monitor.isPending) return <PageLoading label="Loading sync status…" />
  if (!monitor.data)
    return <PageError message="Sync status unavailable." retry={() => void monitor.refetch()} />
  const { accounts } = monitor.data
  const selected = accounts.find((a) => a.account_id === account)
  return (
    <>
      {monitor.isError && (
        <p role="status">Could not refresh sync status. Showing the last update.</p>
      )}
      {!account && !accounts.length ? (
        <FirstConnection name={name} wsId={wsId} canManage={monitor.data.can_manage} />
      ) : (
        <>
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
              name={name}
              refreshing={monitor.isFetching}
              orgId={orgId}
              wsId={wsId}
              account={account}
              data={monitor.data}
              refresh={() => void monitor.refetch()}
            />
          )}
        </>
      )}{' '}
    </>
  )
}

type ActivityProps = {
  name: string
  refreshing: boolean
  wsId: string
  orgId: string
  account: string | null
  data: SyncMonitor
  refresh: () => void
}

function Activity({ name, refreshing, wsId, orgId, account, data, refresh }: ActivityProps) {
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const [historyPage, setHistoryPage] = useState(1)
  const history = useSyncHistory(wsId, account, historyPage, data.accounts)
  const filtered = account
    ? data.accounts.filter((a) => a.account_id === account)
    : filterAccounts(data.accounts, search, status)
  const { current, pages, rows } = accountPage(filtered, page)
  const events = history.data?.data ?? []
  const today = new Date()
  const isToday =
    events.length > 0 &&
    events.every((event) => new Date(event.created_at).toDateString() === today.toDateString())
  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <Heading
          description={`Each active account in ${name} counts the files it can see. A shared file can appear in several accounts.`}
        />
        <Button
          variant="outline"
          className="h-[42px] rounded-full px-4 font-bold shadow-none"
          disabled={refreshing || history.isFetching}
          onClick={() => {
            refresh()
            void history.refetch()
          }}
        >
          <IconRefresh />
          Refresh
        </Button>
      </header>
      {data.can_manage && !account && <IndexStorage wsId={wsId} />}
      <section className="@container space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-xl font-extrabold">{account ? 'Account details' : 'Accounts'}</h2>
          {!account && (
            <>
              <span className="mr-3 text-base text-muted-foreground">{data.accounts.length}</span>
              <div className="mr-auto flex flex-wrap gap-3.5 text-sm text-muted-foreground">
                {Object.entries(statuses).map(([key, label]) => {
                  const count = data.accounts.filter((a) => a.status === key).length
                  return (
                    count > 0 && (
                      <span key={key} className="flex items-center gap-1.5">
                        <span
                          className={
                            colors[key as keyof typeof colors] +
                            ' size-1.5 rounded-full bg-current!'
                          }
                        />
                        {count} {label.toLowerCase()}
                      </span>
                    )
                  )
                })}
              </div>
              <div className="flex w-full flex-wrap items-center gap-2.5 @min-[940px]:w-auto">
                <div className="relative flex-1 @min-[940px]:w-[250px] @min-[940px]:flex-none">
                  <IconSearch
                    size={17}
                    className="absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground"
                  />
                  <Input
                    type="search"
                    aria-label="Search accounts"
                    placeholder="Search accounts"
                    className="h-[38px] min-w-[170px] rounded-[10px] border-border pl-10 text-sm shadow-none max-md:h-11"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value)
                      setPage(1)
                    }}
                  />
                </div>
                <Select
                  value={status || 'all'}
                  onValueChange={(value) => {
                    setStatus(value === 'all' ? '' : value)
                    setPage(1)
                  }}
                >
                  <SelectTrigger
                    aria-label="Filter by status"
                    className="h-[38px] w-full rounded-[10px] border-border shadow-none @min-[360px]:w-[150px] max-md:h-11"
                  >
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
              </div>
            </>
          )}
        </div>
        {!data.can_manage && (
          <p className="text-muted-foreground">
            Only organization owners and admins can manage syncing.
          </p>
        )}
        {rows.length ? (
          <div className="overflow-hidden rounded-[14px] border">
            <table className="block w-full text-left [&_tbody]:block [&_thead]:block [&_tr]:grid [&_tr]:grid-cols-[minmax(0,1fr)_110px] @min-[510px]:[&_tr]:grid-cols-[minmax(0,1fr)_120px_130px] @min-[600px]:[&_tr]:grid-cols-[minmax(0,1fr)_110px_78px_120px] @min-[768px]:[&_tr]:grid-cols-[32.5%_18%_12.5%_1fr_132px] [&_tr]:items-center">
              <thead className="bg-[#f6f9fc] text-sm text-muted-foreground dark:bg-muted">
                <tr className="h-10">
                  <th className="px-3 @2xl:px-5">Account</th>
                  <th>Status</th>
                  <th className="hidden @min-[600px]:table-cell">Files</th>
                  <th className="hidden @min-[768px]:table-cell">Last updated</th>
                  <th className="hidden pr-5 text-right @min-[510px]:table-cell">
                    {data.can_manage ? 'Action' : ''}
                  </th>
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
          <PageEmpty
            icon={IconCloud}
            message={
              data.accounts.length
                ? 'No matching accounts.'
                : 'No active accounts in this workspace.'
            }
            size="section"
          />
        )}
        <Pager name="accounts" current={current} pages={pages} change={setPage} />
      </section>
      <section className="space-y-3">
        <div className="flex items-center gap-3">
          <h2 className="text-xl font-extrabold">Activity history</h2>
          {isToday && (
            <span className="text-sm text-muted-foreground">
              Today, {today.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
            </span>
          )}
        </div>
        {history.isPending ? (
          <PageLoading label="Loading history…" size="section" />
        ) : history.isError ? (
          <PageError message="Could not load activity history. Try refreshing." size="section" />
        ) : (
          <>
            {events.length ? (
              <ol className="divide-y rounded-[14px] border">
                {events.map((event, index) => {
                  const action = event.action
                  return (
                    <li
                      key={index}
                      className="grid min-h-[46px] grid-cols-[1fr_auto] items-center gap-y-1 px-4 py-2 @2xl:grid-cols-[32%_1fr_auto] @2xl:px-5"
                    >
                      <span className="flex min-w-0 items-center gap-3 pr-3 font-bold">
                        {action === 'failed' || action === 'warning' ? (
                          <IconAlertCircle size={18} className="shrink-0 text-rose-600" />
                        ) : action === 'indexed' ? (
                          <IconCircleCheck size={18} className="shrink-0 text-emerald-600" />
                        ) : (
                          <IconRefresh size={18} className="shrink-0 text-primary" />
                        )}
                        <span className="truncate">
                          {data.accounts.find((a) => a.account_id === event.account_id)
                            ?.account_name || event.account_id}
                        </span>
                      </span>
                      <span className="col-span-full row-start-2 text-muted-foreground @2xl:col-span-1 @2xl:row-auto">
                        {messages[action] ?? action.replaceAll('_', ' ')}
                        {event.reason && '. ' + event.reason.replaceAll('_', ' ')}
                      </span>
                      <Timestamp value={event.created_at} />
                    </li>
                  )
                })}
              </ol>
            ) : (
              <PageEmpty icon={IconHistory} message="No activity yet." size="section" />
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

function Heading({ description }: { description: string }) {
  return (
    <div>
      <h1 className="text-[30px] leading-[42px] font-black tracking-tight max-sm:text-2xl">
        Sync &amp; Indexing
      </h1>
      <p className="mt-[5px] text-[15.5px] leading-[22px] text-muted-foreground">{description}</p>
    </div>
  )
}

function FirstConnection({
  name,
  wsId,
  canManage,
}: {
  name: string
  wsId: string
  canManage: boolean
}) {
  return (
    <>
      <Heading
        description={`Track which files are searchable in ${name} and check recent sync activity.`}
      />
      <section className="relative mt-8 flex min-h-[264px] items-center overflow-hidden rounded-[18px] bg-[#eff6ff] p-6 @3xl:px-[38px] dark:bg-primary/10">
        <img
          src={setup}
          alt=""
          className="absolute right-0 hidden h-full max-w-[52%] object-cover object-right @4xl:block dark:opacity-75 dark:mask-l-from-60%"
        />
        <div className="relative max-w-[495px] @4xl:w-[46%]">
          <h2 className="text-[26px] leading-9 font-black tracking-tight">
            No accounts connected yet
          </h2>
          <p className="mt-2 mb-6 text-base leading-[25px] text-muted-foreground">
            Connect a storage account to make your files searchable. Cloudrive indexes file details
            and leaves the originals with your provider.
          </p>
          {canManage ? (
            <ConnectionDialog wsId={wsId}>
              <Button className="h-11 rounded-full bg-[#0078d4] px-5 font-extrabold text-white hover:bg-[#0068ba]">
                <IconPlug />
                Connect account
              </Button>
            </ConnectionDialog>
          ) : (
            <p>Ask an owner or admin to connect an account.</p>
          )}
        </div>
      </section>
      <div className="mt-8 divide-y">
        {(
          [
            [
              IconDatabase,
              'Index storage',
              'Cloudrive measures the size of your search index automatically when indexing starts.',
            ],
            [
              IconHistory,
              'Activity history',
              'Activity events and any errors will appear here after you connect an account.',
            ],
          ] as const
        ).map(([Icon, title, description]) => (
          <section key={title} className="flex items-center gap-4 py-6">
            <Icon className="shrink-0 text-muted-foreground" />
            <div>
              <h2 className="text-[19px] font-extrabold">{title}</h2>
              <p className="mt-1 text-muted-foreground">{description}</p>
            </div>
          </section>
        ))}
      </div>
    </>
  )
}
