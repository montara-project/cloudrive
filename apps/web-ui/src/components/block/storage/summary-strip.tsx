import { formatBytes } from '@cloudrive/shared/lib'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight, TriangleAlert } from 'lucide-react'

import type { StorageSummary } from '@/lib/api/services/types/storage-account'

import { queries } from '@/lib/api/queries'

import { summaryText } from './usage'

export default function SummaryStrip({
  data,
  wsId,
  onStatus,
}: {
  data: StorageSummary
  wsId: string
  onStatus: (s: string) => void
}) {
  const { quota, used_only, by_status } = data
  const accounts = useQuery({
    ...queries.storageAccounts.all(wsId),
    enabled: by_status.expired === 1,
  })
  const expired =
    by_status.expired === 1
      ? accounts.data?.data.find((a) => a.status === 'expired')?.display_name
      : undefined
  const percent = quota.total_bytes
    ? Math.round((100 * quota.used_bytes) / quota.total_bytes)
    : null
  const value =
    'my-1 text-[24px] leading-8 font-black tracking-tight text-[#14243d] @5xl:text-[27px] dark:text-foreground'
  const metric = 'flex flex-col justify-center @3xl:border-l @3xl:pl-[22px]'
  return (
    <div className="mb-1 flex flex-wrap items-center gap-x-5 gap-y-4 rounded-[15px] border px-5 py-[18px] text-sm text-muted-foreground tabular-nums @5xl:px-6">
      <div className="flex grow items-center gap-3 @xl:gap-5">
        <div className="relative grid size-[78px] shrink-0 place-items-center text-xl font-black text-[#14243d] @xl:size-[98px] dark:text-foreground">
          <svg
            className="absolute inset-0 size-full -rotate-90"
            viewBox="0 0 100 100"
            fill="none"
            strokeWidth="10"
            aria-hidden
          >
            <circle cx="50" cy="50" r="45" stroke="var(--border)" />
            <circle
              cx="50"
              cy="50"
              r="45"
              stroke="#107ed6"
              pathLength="100"
              strokeDasharray={Math.min(percent ?? 0, 100) + ' 100'}
            />
          </svg>
          {percent === null ? '—' : percent + '%'}
        </div>
        <div>
          Storage with known limits
          <div className="my-1 flex flex-wrap items-center gap-x-2">
            <strong className={value + ' my-0!'}>
              {percent === null ? '—' : formatBytes(quota.used_bytes)}
            </strong>
            {percent !== null && (
              <span className="text-[15px]">of {formatBytes(quota.total_bytes)}</span>
            )}
          </div>
          <span className="text-[13px]">
            {quota.accounts} of {data.accounts_total} accounts report a limit
          </span>
        </div>
      </div>
      <div className={metric + ' grow'}>
        Free space
        <strong className={value}>
          {percent === null ? '—' : formatBytes(Math.max(0, quota.total_bytes - quota.used_bytes))}
        </strong>
        <span className="text-[13px]">
          Across {quota.accounts} account{quota.accounts === 1 ? '' : 's'}
        </span>
      </div>
      <div className={metric + ' grow'}>
        Usage only<strong className={value}>{summaryText(data, formatBytes).usedOnly}</strong>
        <span className="text-[13px]">
          {used_only.accounts} account{used_only.accounts === 1 ? '' : 's'}, limit unknown
        </span>
      </div>
      {Object.entries(by_status).map(
        ([s, n]) =>
          s !== 'active' &&
          n > 0 && (
            <button
              key={s}
              className="grow basis-full rounded-xl bg-[#fff7e9] p-4 text-left text-[#884500] hover:bg-amber-100 @5xl:max-w-[292px] @5xl:basis-56 dark:bg-amber-950 dark:text-amber-200"
              onClick={() => onStatus(s)}
            >
              <span className="flex items-center gap-2 text-[14.5px] font-extrabold">
                <TriangleAlert size={16} />
                {n} {s.replace('_', ' ')} connection{n === 1 ? '' : 's'}
                <ChevronRight size={14} className="ml-auto" />
              </span>
              {s === 'expired' && (
                <span className="mt-2 block leading-5">
                  Check the credentials{expired ? ' for ' + expired : ''} to refresh{' '}
                  {expired ? 'its ' : ''}storage usage.
                </span>
              )}
            </button>
          )
      )}
    </div>
  )
}
