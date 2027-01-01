import { formatBytes } from '@cloudrive/shared/lib'
import { Button, Input, LoadingRows } from '@cloudrive/shared/ui'
import {
  IconCheck,
  IconPencil,
  IconSearch,
  IconInfoCircle,
  IconPlayerPause,
} from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import type { BalancePolicy } from '@/lib/api/dtos/manager-balance'
import type { CapacityAccount } from '@/lib/api/dtos/manager-capacity'

import { balanceQueries } from '@/lib/api/queries/manager-balance'
import { capacityQueries } from '@/lib/api/queries/manager-capacity'

import { DrivePagination } from '../drive/drive-pagination'
import { AccountPicker } from './account-picker'
import { FirstConnection } from './first-connection'
import LimitsDialog from './limits-dialog'
import { ProviderLogo, accountLabel } from './manager-account'
import { byUrgency, reserveNote } from './overview-model'
import { Failure, when } from './parts'
import PolicyDialog from './policy-dialog'
import { lastResults } from './rebalance-model'

const row =
  'grid grid-cols-2 items-center gap-2 px-4 @4xl:grid-cols-[minmax(0,2fr)_1fr_1fr_0.7fr_0.7fr_0.7fr_7rem]'
const edit = 'justify-self-end px-1 font-bold text-primary'
function identity(name: string, email: string | null, slug = 'google_drive') {
  return (
    <span className="flex min-w-0 items-center gap-3">
      <ProviderLogo slug={slug} />
      <span className="min-w-0">
        <strong className="block truncate">{name}</strong>
        {name !== email && (
          <span className="block truncate text-xs text-muted-foreground">{email}</span>
        )}
      </span>
    </span>
  )
}
export default function Settings({ wsId }: { wsId: string }) {
  const query = useQuery(capacityQueries.overview(wsId))
  const [editing, setEditing] = useState<CapacityAccount>()
  const [term, search] = useState('')
  const [account, choose] = useState('')
  const [index, setIndex] = useState(0)
  if (query.isPending) return <LoadingRows label="Loading limits…" count={3} />
  if (query.isError)
    return <Failure error={query.error} retry={() => void query.refetch()} size="page" />
  const all = query.data.accounts
  if (!all.length) return <FirstConnection wsId={wsId} tab="settings" />
  const matches = byUrgency(
    all.filter(
      (a) =>
        (!account || a.account_id === account) &&
        [accountLabel(a), a.email].some((v) => v?.toLowerCase().includes(term.toLowerCase().trim()))
    )
  )
  const page = Math.min(index, Math.max(0, Math.ceil(matches.length / 6) - 1)),
    start = page * 6
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <div className="mr-auto">
          <h2 className="text-xl font-extrabold">Reserves and alerts</h2>
          <p className="mt-1 text-muted-foreground">
            Keep space free for other apps and choose when Cloudrive warns you.
          </p>
        </div>
        <div className="relative flex w-full items-center @lg:w-64">
          <IconSearch size={17} className="absolute left-3 text-muted-foreground" />
          <Input
            type="search"
            placeholder="Search name or email"
            aria-label="Search name or email"
            className="h-10 rounded-xl border-border pl-10 shadow-none"
            value={term}
            onChange={(e) => {
              search(e.target.value)
              setIndex(0)
            }}
          />
        </div>
        <AccountPicker
          allowAll
          label="Account"
          value={account}
          onChange={(v) => {
            choose(v)
            setIndex(0)
          }}
          accounts={all.map((a) => ({
            account_id: a.account_id,
            account_name: accountLabel(a),
            email: a.email ?? '',
            provider_slug: a.provider,
          }))}
        />
      </div>
      <div className="overflow-hidden rounded-2xl border">
        <div
          className={
            row +
            ' min-h-10 bg-muted/40 text-[13px] font-bold text-muted-foreground @max-4xl:hidden'
          }
        >
          {['Account', 'Used', 'Reserve', 'Target', 'Warning', 'Critical'].map((label) => (
            <span key={label}>{label}</span>
          ))}
        </div>
        {matches.slice(start, start + 6).map((a) => (
          <div
            key={a.account_id}
            className={
              row + ' min-h-[51px] border-t py-1 hover:bg-blue-50 dark:hover:bg-muted @max-4xl:py-3'
            }
          >
            {identity(accountLabel(a), a.email, a.provider)}
            <span className="flex items-center gap-2 font-bold">
              {a.used_percent === null ? (
                'Unknown'
              ) : (
                <>
                  <span className="h-1.5 w-1/2 overflow-hidden rounded-full bg-muted">
                    <span
                      className={
                        'block h-full rounded-full ' +
                        (a.level === 'critical'
                          ? 'bg-red-500'
                          : a.level === 'warning'
                            ? 'bg-amber-500'
                            : 'bg-blue-500')
                      }
                      style={{ width: Math.min(a.used_percent, 100) + '%' }}
                    />
                  </span>
                  {Math.round(a.used_percent)}%
                </>
              )}
            </span>
            <span title={reserveNote(a)}>
              <span className="@4xl:hidden">Reserve </span>
              {a.reserve_bytes ? formatBytes(a.reserve_bytes) : 'None'}{' '}
              {a.reserve_is_default && a.reserve_bytes > 0 && <small>Default</small>}
            </span>
            {Object.entries({
              Target: a.target_percent,
              Warning: a.warning_percent,
              Critical: a.critical_percent,
            }).map(([k, v]) => (
              <span key={k}>
                <span className="@4xl:hidden">{k} </span>
                {v}%
              </span>
            ))}
            <Button
              className={edit}
              variant="ghost"
              aria-label={'Edit limits for ' + accountLabel(a)}
              onClick={() => setEditing(a)}
            >
              <IconPencil />
              Edit limits
            </Button>
          </div>
        ))}
        {!matches.length && <p className="p-4 text-center">No matching accounts</p>}
        <DrivePagination
          page={page}
          pageSize={6}
          start={start}
          end={Math.min(start + 6, matches.length)}
          count={matches.length}
          total={matches.length}
          label="accounts"
          searching={false}
          account=""
          go={setIndex}
          busy={false}
          loading={false}
        />
      </div>
      {editing && (
        <LimitsDialog wsId={wsId} account={editing} all={all} close={() => setEditing(undefined)} />
      )}
      <Rules wsId={wsId} />
    </div>
  )
}

function Rules({ wsId }: { wsId: string }) {
  const query = useQuery(balanceQueries.policies(wsId))
  const [editing, setEditing] = useState<BalancePolicy>()
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-extrabold">Rebalance rules</h2>
          <p className="mt-1 text-muted-foreground">
            Scheduled checks suggest files to balance or archive. Nothing moves without your
            approval.
          </p>
        </div>
        <span className="flex items-center gap-2 text-muted-foreground">
          <IconInfoCircle size={16} />
          Google Drive root accounts only
        </span>
      </div>
      {query.isPending ? (
        <LoadingRows label="Loading rules…" count={3} />
      ) : query.isError ? (
        <Failure error={query.error} retry={() => void query.refetch()} size="section" />
      ) : !query.data.length ? (
        <p>Rules need an active Google Drive account connected at its root folder.</p>
      ) : (
        <ul className="divide-y rounded-2xl border">
          {query.data.map((p) => (
            <li
              key={p.account_id}
              className="grid min-h-[74px] grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 @4xl:grid-cols-[minmax(0,1.5fr)_5rem_1fr_2.8fr_7rem]"
            >
              {identity(p.account_name || p.email, p.email)}
              <span
                className={
                  'flex w-fit items-center gap-2 rounded-lg px-3 py-1 text-xs font-bold ' +
                  (p.enabled
                    ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200'
                    : 'bg-muted')
                }
              >
                {p.enabled ? (
                  <>
                    <IconCheck size={14} />
                    On
                  </>
                ) : (
                  <>
                    <IconPlayerPause size={14} />
                    Off
                  </>
                )}
              </span>
              <div>
                <strong>
                  {p.archive_target_account_id
                    ? `Archive to ${p.archive_target_name}`
                    : `${p.trigger_percent}% → ${p.target_percent}%`}
                </strong>
                <p className="text-[13px] text-muted-foreground">Every {p.interval_hours} hours</p>
              </div>
              <div className="@max-4xl:col-span-full">
                <strong>
                  Files over {formatBytes(p.min_size_bytes)} · Unchanged for {p.min_age_days} days
                  {p.archive_types.length > 0 && ` · ${p.archive_types.join(', ')}`}
                </strong>
                <p title={when(p.last_run_at)} className="text-[13px] text-muted-foreground">
                  {p.last_result && (lastResults[p.last_result] ?? 'No result available') + ' · '}
                  {!p.enabled
                    ? 'Checks paused'
                    : p.next_run_at
                      ? 'Next check ' + when(p.next_run_at)
                      : 'Awaiting next check'}
                </p>
              </div>
              <Button
                className={edit}
                variant="ghost"
                aria-label={'Edit rule for ' + p.account_name}
                onClick={() => setEditing(p)}
              >
                <IconPencil />
                Edit rule
              </Button>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <PolicyDialog
          wsId={wsId}
          policy={editing}
          accounts={query.data ?? []}
          close={() => setEditing(undefined)}
        />
      )}
    </section>
  )
}
