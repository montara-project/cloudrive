import { formatBytes } from '@cloudrive/shared/lib'
import { Button } from '@cloudrive/shared/ui'
import { IconAlertTriangle, IconInfoCircle, IconKey, IconSearch } from '@tabler/icons-react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useState } from 'react'

import type { Pool } from '@/lib/api/models/pools'

import { PageEmpty } from '@/components/block/common/page-status'
import { poolQueries } from '@/lib/api/queries/pools'

import { plural } from '../dashboard/dashboard-model'
import { GoogleAccount, listHeader, Search } from '../drive/shared-controls'
import { formatRelTime } from '../settings/s3-parts'
import { ConnectionDialog } from '../storage/connection-dialog'
import { PoolDistributionCard } from './pool-distribution'
import { accountLabel } from './pool-model'
import {
  Capacity,
  chartColors,
  freeSpace,
  MemberBadge,
  poolHeading,
  poolOutline,
} from './pool-parts'
import { PoolRoutingSection } from './pool-routing'
import { PoolShare } from './pool-share'

const columns =
  '@min-[52rem]:grid-cols-[minmax(0,1.5fr)_0.75fr_minmax(120px,0.85fr)_1.2fr_0.7fr_0.9fr] gap-x-2.5 @min-[62rem]:gap-x-4'

export function PoolOverview({ wsId, pool }: { wsId: string; pool: Pool }) {
  const { capacity, members } = pool
  // Load the root folder listing first so distribution can reuse the verified dedup index.
  const rootFiles = useInfiniteQuery(poolQueries.files(wsId, pool.id, undefined))
  const filesReady = rootFiles.isSuccess || rootFiles.isError
  const [query, setQuery] = useState('')
  const sorted = members
    .filter((m) => accountLabel(m).toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => Number(a.can_upload) - Number(b.can_upload))
  const disconnected = members.filter((m) => m.status === 'disconnected')
  const ready = members.filter((m) => m.can_upload)
  const largest = ready
    .filter((m) => m.free_bytes !== null)
    .sort((a, b) => b.free_bytes! - a.free_bytes!)[0]
  const known = members.filter(
    (m) =>
      (m.status === 'ok' || m.status === 'read_only') &&
      m.total_bytes !== null &&
      m.used_bytes !== null &&
      m.free_bytes !== null
  )
  const colors = new Map(known.map((m, i) => [m.account_id, chartColors[i % chartColors.length]]))
  return (
    <div className="space-y-5">
      {!!disconnected.length && (
        <div
          role="status"
          className="flex items-center flex-wrap gap-3 rounded-xl border border-amber-300/60 bg-amber-50 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200 px-4 py-3"
        >
          <IconAlertTriangle className="size-5 shrink-0" />
          <div className="flex-[1_1_215px] min-w-0 wrap-anywhere">
            <p className="text-[15px] font-extrabold">
              {disconnected.length === 1
                ? disconnected[0].display_name + ' is disconnected'
                : plural(disconnected.length, 'account') + ' are disconnected'}
            </p>
            <p className="mt-0.5">
              {ready.length
                ? plural(ready.length, 'account') + ' can still receive uploads.'
                : 'No accounts can receive uploads right now.'}{' '}
              Reconnect{' '}
              {disconnected.length === 1
                ? disconnected[0].display_name
                : 'each disconnected account'}{' '}
              to include its storage.
            </p>
          </div>
          <ConnectionDialog wsId={wsId}>
            <Button className={poolOutline + ' border-amber-300 text-foreground'} variant="outline">
              <IconKey />
              Reconnect account
            </Button>
          </ConnectionDialog>
        </div>
      )}
      <div className="grid items-stretch gap-5 @min-[52rem]:grid-cols-[1.06fr_1fr]">
        <section className="min-w-0 rounded-[15px] border p-4 sm:p-6 space-y-4">
          <h2 className={poolHeading}>Combined capacity</h2>
          <div className="flex items-center flex-wrap gap-2 tabular-nums">
            <strong className="text-[32px] font-black tracking-tight leading-10">
              {freeSpace(capacity.used_bytes)}
            </strong>
            <span className="text-muted-foreground">of {freeSpace(capacity.total_bytes)} used</span>
            <strong className="ml-auto text-[15px] text-primary">
              {freeSpace(capacity.free_bytes)} free
            </strong>
          </div>
          {capacity.total_bytes !== null && capacity.total_bytes > 0 && (
            <>
              <div className="rounded-full flex h-3.5 bg-muted overflow-hidden" aria-hidden>
                {known.map((m) => (
                  <span
                    key={m.account_id}
                    className={colors.get(m.account_id)}
                    style={{ width: (100 * m.used_bytes!) / capacity.total_bytes! + '%' }}
                  />
                ))}
              </div>
              <ul className="flex flex-wrap gap-x-5 gap-y-2 text-[13px] font-bold">
                {known.map((m) => (
                  <li key={m.account_id} className="inline-flex items-center gap-2 wrap-anywhere">
                    <span
                      className={'size-2.5 rounded-full shrink-0 ' + colors.get(m.account_id)}
                    />
                    {m.display_name}
                  </li>
                ))}
              </ul>
            </>
          )}
          <div className="flex items-start gap-2 border-t pt-5 text-[13px] text-muted-foreground">
            <IconInfoCircle className="mt-0.5 size-4 shrink-0" />
            <p className="wrap-anywhere">
              Each file must fit in one account.{' '}
              {largest &&
                largest.display_name +
                  ' has the most free space at ' +
                  formatBytes(largest.free_bytes) +
                  '.'}{' '}
              {capacity.unknown_accounts > disconnected.length &&
                plural(capacity.unknown_accounts - disconnected.length, 'account') +
                  ' excluded from totals because capacity is unavailable.'}
            </p>
          </div>
        </section>
        <PoolDistributionCard wsId={wsId} pool={pool} filesReady={filesReady} colors={colors} />
      </div>
      <PoolRoutingSection wsId={wsId} pool={pool} />
      <section className="space-y-3.5">
        <div className="flex flex-wrap gap-2 justify-between items-center">
          <h2 className={poolHeading}>Accounts</h2>
          <PoolShare key={pool.id} wsId={wsId} pool={pool} />
          <Search
            label="Search by name or email"
            value={query}
            change={setQuery}
            className="ml-auto w-[295px] max-w-full"
          />
        </div>
        <div className="rounded-[15px] border">
          <div className={listHeader + ' hidden @min-[52rem]:grid rounded-t-[14px] ' + columns}>
            <span>Account</span>
            <span>Folder role</span>
            <span>Status</span>
            <span>Storage used</span>
            <span>Free space</span>
            <span>Last checked</span>
          </div>
          <ul className="divide-y">
            {sorted.map((m) => (
              <li
                key={m.account_id}
                data-pool-account={m.account_id}
                className={
                  'grid items-center px-4 py-3 min-h-[76px] gap-y-2 hover:bg-primary/5 wrap-anywhere @max-[52rem]:grid-cols-2 @max-[26rem]:grid-cols-1 ' +
                  columns
                }
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <GoogleAccount />
                  <div>
                    <p className="font-extrabold">{m.display_name}</p>
                    {m.email && m.email !== m.display_name && (
                      <p className="text-[13px] text-muted-foreground">{m.email}</p>
                    )}
                  </div>
                </div>
                <span className="text-muted-foreground">
                  {m.role === 'owner' ? 'Folder owner' : 'Editor'}
                </span>
                <div>
                  <MemberBadge status={m.status} />
                  {!m.can_upload && m.status === 'ok' && (
                    <p className="text-xs text-muted-foreground">Not receiving uploads</p>
                  )}
                </div>
                <Capacity value={m} label={'Storage used by ' + m.display_name} />
                <span className="font-bold">
                  {freeSpace(m.free_bytes)}
                  <span className="@min-[52rem]:sr-only"> free</span>
                </span>
                <span className="text-muted-foreground">
                  {m.checked_at && !m.checked_at.startsWith('0001-') ? (
                    <time dateTime={m.checked_at} title={new Date(m.checked_at).toLocaleString()}>
                      <span className="@min-[52rem]:sr-only">Checked </span>
                      {formatRelTime(m.checked_at)}
                    </time>
                  ) : (
                    'Not checked yet'
                  )}
                </span>
              </li>
            ))}
          </ul>
          {!sorted.length && (
            <PageEmpty icon={IconSearch} message="No accounts match your search." size="section" />
          )}
        </div>
      </section>
    </div>
  )
}
