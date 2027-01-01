import { formatBytes, toastAxiosError } from '@cloudrive/shared/lib'
import {
  BusyLabel,
  Button,
  Input,
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
  SelectValue,
} from '@cloudrive/shared/ui'
import {
  IconAlertTriangle,
  IconChevronRight,
  IconCircleDot,
  IconCloud,
  IconRefresh,
  IconSearch,
  IconSortDescending,
} from '@tabler/icons-react'
import { useState } from 'react'
import { toast } from 'sonner'

import type { CapacityAccount, CapacityOverview } from '@/lib/api/dtos/manager-capacity'

import { PageEmpty } from '@/components/block/common/page-status'
import { providerTitle } from '@/components/layout/account-name'
import { useCapacityMutations } from '@/lib/api/queries/manager-capacity'

import type { TransferStart } from './overview-model'

import { DrivePagination } from '../drive/drive-pagination'
import { formatRelTime } from '../settings/s3-parts'
import AccountCapacity, { Status } from './account-capacity'
import { FirstConnection } from './first-connection'
import { ProviderLogo, accountLabel } from './manager-account'
import {
  capacityStatus,
  driveActions,
  driveFiles,
  moveDestination,
  filterCapacity,
  needsAttention,
  uploadBlock,
} from './overview-model'
import { count, when } from './parts'
import { useTransferAccounts } from './transfers/use-transfer-accounts'

const primary = 'rounded-full bg-[#0078d4] px-5 font-extrabold text-white hover:bg-[#0069bf]'
const row =
  'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-4 @4xl:grid-cols-[minmax(0,1.5fr)_9rem_minmax(0,1fr)_9rem] @6xl:grid-cols-[minmax(0,2fr)_minmax(9rem,1.1fr)_minmax(0,1.5fr)_0.75fr_0.95fr_0.85fr_9rem]'
export function CheckNow({ wsId, accounts }: { wsId: string; accounts: CapacityAccount[] }) {
  const { refresh } = useCapacityMutations(wsId)
  const latest = accounts.reduce(
    (v, a) => Math.max(v, a.measured_at ? Date.parse(a.measured_at) : 0),
    0
  )
  return (
    <div className="flex items-center gap-4">
      {!!latest && (
        <span className="hidden text-[13px] text-muted-foreground @lg:inline">
          Checked {formatRelTime(new Date(latest).toISOString())}
        </span>
      )}
      <Button
        className={primary + ' h-10 max-sm:px-3'}
        disabled={refresh.isPending}
        onClick={() =>
          refresh.mutate([], {
            onError: toastAxiosError,
            onSuccess: (data) => {
              const failed = data.accounts.filter((a) => a.failure).length
              if (failed) toast.warning(count(failed, 'account') + ' could not be checked')
              else toast.success('Storage is up to date')
            },
          })
        }
      >
        {refresh.isPending ? (
          <BusyLabel>Checking…</BusyLabel>
        ) : (
          <>
            <IconRefresh />
            Check now
          </>
        )}
      </Button>
    </div>
  )
}

function Summary({ data, review }: { data: CapacityOverview; review: () => void }) {
  const { totals, accounts } = data
  const known = accounts.filter((a) => a.total_bytes !== null).length
  const percent = totals.total_bytes
    ? Math.round((totals.used_bytes / totals.total_bytes) * 100)
    : null
  const near = accounts.filter(needsAttention)
  const blocked = near.find((a) => uploadBlock(a))
  return (
    <section
      aria-label="Storage summary"
      className="flex flex-wrap items-center gap-5 rounded-2xl border p-5 text-muted-foreground @6xl:px-6"
    >
      <div className="flex flex-auto items-center gap-4 @xl:gap-5">
        <div
          style={{ background: 'conic-gradient(#107ed5 ' + (percent ?? 0) + '%, #e5eff9 0)' }}
          className="grid size-20 shrink-0 place-items-center rounded-full p-2 @xl:size-[98px] @xl:p-2.5"
        >
          <span className="grid size-full place-items-center rounded-full bg-background text-xl font-black text-foreground">
            {percent === null ? '—' : percent + '%'}
          </span>
        </div>
        <div>
          <p className="font-semibold">Storage used</p>
          <div className="my-1 flex flex-wrap items-center gap-x-2">
            <strong className="text-2xl font-black text-foreground @5xl:text-[28px]">
              {known ? formatBytes(totals.used_bytes) : '—'}
            </strong>
            {!!known && (
              <span className="text-base font-bold">of {formatBytes(totals.total_bytes)}</span>
            )}
          </div>
          <p className="text-[13px]">
            {known} of {accounts.length} accounts have known limits
          </p>
        </div>
      </div>
      {Object.entries({
        'Available for uploads': [totals.available_bytes, 'After reserves'],
        'Total reserve': [totals.reserve_bytes, 'Set aside for apps'],
      } as const).map(([label, [value, detail]]) => (
        <div className="flex-auto @2xl:border-l @2xl:pl-6" key={label}>
          <p className="font-semibold">{label}</p>
          <p className="my-1 text-2xl font-black text-foreground @5xl:text-[28px]">
            {known ? formatBytes(value) : '—'}
          </p>
          <p className="text-[13px]">{detail}</p>
        </div>
      ))}
      {!!near.length && (
        <button
          onClick={review}
          className="w-full rounded-xl bg-[#fff7ea] p-4 text-left text-amber-900 hover:bg-orange-100 dark:bg-amber-950 dark:text-amber-100 @6xl:w-[30%]"
        >
          <strong className="flex items-center gap-2">
            <IconAlertTriangle size={17} />
            {count(near.length, 'account')} near capacity
            <IconChevronRight size={15} className="ml-auto" />
          </strong>
          <span className="mt-2 block text-[13px] wrap-anywhere">
            {blocked
              ? 'Uploads blocked on ' +
                accountLabel(blocked) +
                '. ' +
                formatBytes(blocked.free_bytes) +
                ' free with a ' +
                formatBytes(blocked.reserve_bytes) +
                ' reserve.'
              : 'Review accounts approaching their storage limits.'}
          </span>
          <span className="mt-1 block text-[13px] font-bold underline">Review rebalance</span>
        </button>
      )}
    </section>
  )
}

export default function Overview({
  wsId,
  data,
  cleanup,
  transfer,
  rebalance,
}: {
  wsId: string
  data: CapacityOverview
  cleanup: () => void
  transfer: (pair: TransferStart) => void
  rebalance: () => void
}) {
  const { accounts } = data
  const transfers = useTransferAccounts(wsId)
  const supported = new Set(transfers.accounts.map((a) => a.id))
  const move = (source: CapacityAccount) =>
    transfer({
      source: source.account_id,
      destination: moveDestination(source, accounts, supported),
    })
  const [term, setTerm] = useState('')
  const [provider, setProvider] = useState('all')
  const [status, setStatus] = useState('all')
  const [sort, setSort] = useState('Fullest first')
  const [index, setIndex] = useState(0)
  const [selected, select] = useState('')
  if (!accounts.length) return <FirstConnection wsId={wsId} />
  const results = filterCapacity(accounts, term, provider, status, sort)
  const page = Math.min(index, Math.max(0, Math.ceil(results.length / 10) - 1))
  const start = page * 10
  const active = results.findIndex((a) => a.account_id === selected)
  function filter(
    label: string,
    Icon: typeof IconCloud,
    value: string,
    change: (s: string) => void,
    options: Record<string, string>
  ) {
    return (
      <Select
        value={value}
        onValueChange={(v) => {
          change(v)
          setIndex(0)
        }}
      >
        <SelectTrigger
          aria-label={label}
          className="h-10 w-auto max-w-full rounded-[10px] border-border font-bold shadow-none"
        >
          <Icon size={16} />
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {Object.entries(options).map(([key, title]) => (
            <SelectItem key={key} value={key}>
              {title}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    )
  }
  return (
    <div className="space-y-3.5">
      <Summary data={data} review={rebalance} />
      <div className="flex flex-wrap items-center gap-2.5">
        <h2 className="mr-auto text-xl font-extrabold">
          Accounts{' '}
          <span className="ml-1 text-base font-bold text-muted-foreground">{results.length}</span>
        </h2>
        <div className="relative flex w-full items-center @5xl:w-[22%]">
          <IconSearch size={17} className="absolute left-3 text-muted-foreground" />
          <Input
            type="search"
            placeholder="Search name or email"
            aria-label="Search name or email"
            className="h-10 rounded-[10px] border-border pl-10 shadow-none"
            value={term}
            onChange={(e) => {
              setTerm(e.target.value)
              setIndex(0)
            }}
          />
        </div>
        {filter('Provider', IconCloud, provider, setProvider, {
          all: 'Provider',
          ...Object.fromEntries(
            accounts.map((a) => [a.provider, providerTitle(a.provider) || a.provider])
          ),
        })}
        {filter('Status', IconCircleDot, status, setStatus, {
          all: 'All statuses',
          attention: 'Near capacity',
          ...Object.fromEntries(accounts.map((a) => [capacityStatus(a), capacityStatus(a)])),
          ...(status === 'all' || status === 'attention' ? {} : { [status]: status }),
        })}
        {filter('Sort accounts', IconSortDescending, sort, setSort, {
          'Fullest first': 'Fullest first',
          Name: 'Name',
          'Most upload space': 'Most upload space',
        })}
      </div>
      <div className="overflow-hidden rounded-2xl border">
        <div
          aria-hidden
          className={
            row +
            ' min-h-10 bg-[#f6f9fd] text-[13px] font-bold text-muted-foreground dark:bg-muted @max-4xl:hidden'
          }
        >
          <span>Account</span>
          <span>Status</span>
          <span>Storage used {sort === 'Fullest first' && '↓'}</span>
          <span className="@max-6xl:hidden">Reserve</span>
          <span className="@max-6xl:hidden">Upload space</span>
          <span className="@max-6xl:hidden">Last checked</span>
          <span>Actions</span>
        </div>
        {results.slice(start, start + 10).map((a) => {
          const name = accountLabel(a)
          const { reason } = driveActions(a, supported)
          const files = driveFiles(a)
          const state = capacityStatus(a)
          const color =
            state === 'Uploads blocked' || state === 'Almost full'
              ? 'bg-red-500'
              : state === 'Filling up'
                ? 'bg-amber-500'
                : state === 'Healthy'
                  ? 'bg-[#278de9]'
                  : 'bg-slate-400'
          return (
            <div
              key={a.account_id}
              className={
                row +
                ' relative min-h-[50px] w-full border-t py-2 text-left text-[13px] text-muted-foreground hover:bg-blue-50 dark:hover:bg-muted @4xl:py-1'
              }
            >
              <span className="flex min-w-0 items-center gap-3">
                <ProviderLogo slug={a.provider} />
                <span className="min-w-0">
                  <strong className="block truncate text-sm text-foreground">{name}</strong>
                  {a.email !== name && <span className="block truncate text-xs">{a.email}</span>}
                </span>
              </span>
              <Status label={state} />
              <span className="space-y-1 @max-4xl:col-span-2">
                <span className="flex flex-wrap justify-between gap-1">
                  <strong className="text-foreground">
                    {a.used_bytes === null
                      ? 'Not measured'
                      : formatBytes(a.used_bytes) +
                        (a.partial ? '+' : '') +
                        (a.total_bytes !== null ? ' / ' + formatBytes(a.total_bytes) : '')}
                  </strong>
                  {a.used_percent !== null && <span>{Math.round(a.used_percent)}%</span>}
                </span>
                {a.used_percent !== null && (
                  <span className="block h-[5px] overflow-hidden rounded-full bg-slate-200 dark:bg-muted">
                    <span
                      className={'block h-full rounded-full ' + color}
                      style={{ width: Math.min(100, a.used_percent) + '%' }}
                    />
                  </span>
                )}
                {files !== null && a.other_bytes !== null && (
                  <span className="block text-xs" title="Other includes Gmail and Google Photos">
                    Drive {formatBytes(files)} · Other {formatBytes(a.other_bytes)}
                  </span>
                )}
              </span>
              <span className="@4xl:@max-6xl:hidden">
                <span className="@6xl:hidden">Reserve </span>
                {a.reserve_bytes === 0 ? '0 GB' : formatBytes(a.reserve_bytes)}
              </span>
              <strong
                className={
                  '@4xl:@max-6xl:hidden ' +
                  (a.available_bytes === 0 ? 'text-red-600' : 'text-foreground')
                }
              >
                <span className="@6xl:hidden">Upload space </span>
                {a.available_bytes === null
                  ? 'Unknown'
                  : a.available_bytes === 0
                    ? '0 GB'
                    : formatBytes(a.available_bytes)}
              </strong>
              <span title={when(a.measured_at)} className="@4xl:@max-6xl:hidden">
                {a.measured_at ? formatRelTime(a.measured_at) : 'Never'}
              </span>
              <span className="flex items-center justify-between gap-1 font-bold text-primary">
                <button
                  aria-label={[
                    'Show trend for ' + name,
                    a.email,
                    providerTitle(a.provider),
                    state,
                    formatBytes(a.used_bytes) + ' used',
                    formatBytes(a.reserve_bytes) + ' reserve',
                    formatBytes(a.available_bytes) + ' available',
                    'Checked ' + when(a.measured_at),
                  ].join(', ')}
                  onClick={() => select(a.account_id)}
                  className="min-h-11 after:absolute after:inset-0 hover:underline @4xl:min-h-8"
                >
                  Trend
                </button>
                <Button
                  variant="ghost"
                  className="relative h-11 px-2 text-[13px] font-bold text-primary disabled:pointer-events-auto @4xl:h-8"
                  aria-label={'Move files from ' + name}
                  aria-description={reason || undefined}
                  title={reason || 'Move files from ' + name}
                  disabled={!!reason}
                  onClick={() => move(a)}
                >
                  Move files
                </Button>
              </span>
            </div>
          )
        })}
        {!results.length && (
          <PageEmpty icon={IconSearch} message="No matching accounts" size="section" />
        )}
        <DrivePagination
          page={page}
          start={start}
          end={Math.min(results.length, start + 10)}
          count={results.length}
          total={results.length}
          label={results.length === 1 ? 'account' : 'accounts'}
          pageSize={10}
          account=""
          go={setIndex}
          searching={false}
          loading={false}
          busy={false}
        />
      </div>
      {active >= 0 && (
        <AccountCapacity
          wsId={wsId}
          account={results[active]}
          all={accounts}
          close={() => select('')}
          previous={active ? () => select(results[active - 1].account_id) : undefined}
          next={
            active + 1 < results.length ? () => select(results[active + 1].account_id) : undefined
          }
          cleanup={cleanup}
          actions={driveActions(results[active], supported)}
          move={() => move(results[active])}
        />
      )}
    </div>
  )
}
