import { formatBytes } from '@cloudrive/shared/lib'
import { BusyLabel, Progress } from '@cloudrive/shared/ui'
import { useQuery } from '@tanstack/react-query'

import type { Pool } from '@/lib/api/models/pools'

import { poolQueries } from '@/lib/api/queries/pools'

import { distributionSharePercent } from './pool-model'
import { Notice, poolHeading } from './pool-parts'

type Props = {
  wsId: string
  pool: Pool
  filesReady: boolean
  colors: Map<string, string>
}

export function PoolDistributionCard({ wsId, pool, filesReady, colors }: Props) {
  const query = useQuery(poolQueries.distribution(wsId, pool.id, pool.folder_id, filesReady))
  const memberNames = new Map(pool.members.map((m) => [m.account_id, m.display_name]))

  return (
    <section
      aria-label="Distribution by owner"
      data-pool-distribution
      className="min-w-0 space-y-4 rounded-[15px] border p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className={poolHeading}>Distribution by owner</h2>
        {query.isSuccess && (
          <span className="text-muted-foreground tabular-nums">
            {query.data.files} {query.data.files === 1 ? 'file' : 'files'} ·{' '}
            {formatBytes(query.data.bytes)}
          </span>
        )}
      </div>
      <p className="text-muted-foreground wrap-anywhere">
        Files directly in {pool.folder_name}, excluding subfolders.
      </p>
      {!filesReady || query.isPending ? (
        <BusyLabel>Calculating distribution…</BusyLabel>
      ) : query.isError ? (
        <Notice error={query.error} retry={() => void query.refetch()} />
      ) : (
        <>
          {query.data.unknown_sizes > 0 && (
            <p className="text-muted-foreground">
              {query.data.unknown_sizes} files with unknown size
            </p>
          )}
          {(query.data.partial || query.data.stale) && (
            <p
              role="status"
              className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-muted-foreground"
            >
              {query.data.partial
                ? 'This breakdown may be incomplete because some accounts could not be checked.'
                : 'Showing a cached snapshot that may be slightly out of date.'}
            </p>
          )}

          {query.data.accounts.length === 0 ? (
            <p className="text-xs text-muted-foreground">No direct files in this folder yet.</p>
          ) : (
            <ul className="space-y-4">
              {query.data.accounts.map((row) => {
                const label = (row.account_id && memberNames.get(row.account_id)) || row.name
                const share = distributionSharePercent(
                  row.bytes,
                  query.data.bytes,
                  row.files,
                  query.data.files
                )
                return (
                  <li
                    key={row.account_id ?? `external:${row.name}`}
                    data-distribution-owner={row.account_id ?? row.name}
                    className="space-y-1.5"
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                      <span className="font-bold wrap-anywhere">{label}</span>
                      <span className="text-muted-foreground tabular-nums">
                        {row.files} {row.files === 1 ? 'file' : 'files'} · {formatBytes(row.bytes)}
                        {row.unknown_sizes > 0 && ` (+${row.unknown_sizes} unknown)`} · {share}%
                      </span>
                    </div>
                    <Progress
                      aria-label={`${label} share`}
                      value={share}
                      indicatorClassName={colors.get(row.account_id ?? '') ?? 'bg-slate-500'}
                    />
                  </li>
                )
              })}
            </ul>
          )}
        </>
      )}
    </section>
  )
}
