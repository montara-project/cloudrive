import { useInfiniteQuery } from '@tanstack/react-query'

import type { Pool } from '@/lib/api/models/pools'

import { AccountIdentity } from '@/components/layout/account-identity'
import { poolQueries } from '@/lib/api/queries/pools'

import { PoolDistributionCard } from './pool-distribution'
import { accountLabel } from './pool-model'
import { Capacity, MemberBadge } from './pool-parts'

export function PoolOverview({ wsId, pool }: { wsId: string; pool: Pool }) {
  const { capacity, members } = pool
  // Load the root folder listing first so distribution can reuse the verified dedup index.
  const rootFiles = useInfiniteQuery(poolQueries.files(wsId, pool.id, undefined))
  const filesReady = rootFiles.isSuccess || rootFiles.isError

  return (
    <div className="space-y-5">
      <section className="space-y-3 rounded-2xl border bg-card p-4">
        <h2 className="font-semibold">Combined capacity</h2>
        <Capacity value={capacity} label="Combined capacity used" />
        <p className="text-xs text-muted-foreground">
          Each Google account is counted once.
          {capacity.unknown_accounts > 0 &&
            ` ${capacity.unknown_accounts} ${capacity.unknown_accounts === 1 ? 'account is' : 'accounts are'} not included because Google reports no personal limit or the account is unavailable.`}{' '}
          A single file must fit in one account.
        </p>
      </section>
      <PoolDistributionCard wsId={wsId} pool={pool} filesReady={filesReady} />
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Accounts</h2>
        <ul className="grid gap-3 @2xl:grid-cols-2">
          {members.map((m) => (
            <li
              key={m.account_id}
              data-pool-account={m.account_id}
              className="min-w-0 space-y-3 rounded-xl border p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <AccountIdentity wrap name={accountLabel(m)} slug="google_drive" />
                  <p className="text-xs text-muted-foreground">
                    {m.role === 'owner' ? 'Folder owner' : 'Editor'}
                    {!m.can_upload && ' · Not receiving uploads'}
                  </p>
                </div>
                <MemberBadge status={m.status} />
              </div>
              <Capacity value={m} label={`Storage used by ${m.display_name}`} />
              <p className="text-xs text-muted-foreground">
                {m.checked_at
                  ? `Checked ${new Date(m.checked_at).toLocaleString()}`
                  : 'Not checked yet'}
              </p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
