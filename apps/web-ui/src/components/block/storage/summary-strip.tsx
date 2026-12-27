import { formatBytes } from '@cloudrive/shared/lib'

import type { StorageSummary } from '@/lib/api/services/types/storage-account'

import { summaryText } from './usage'

export default function SummaryStrip({
  data,
  onStatus,
}: {
  data: StorageSummary
  onStatus: (s: string) => void
}) {
  const text = summaryText(data, formatBytes)
  const { quota, used_only } = data
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border bg-card px-4 py-3 text-xs tabular-nums">
      <div>
        <div className="text-sm font-semibold">
          {data.accounts_total} {data.accounts_total === 1 ? 'account' : 'accounts'}
        </div>
        {data.oldest_checked_at && (
          <time
            className="text-muted-foreground"
            dateTime={data.oldest_checked_at}
            title={new Date(data.oldest_checked_at).toLocaleString()}
          >
            Oldest check ·{' '}
            {new Date(data.oldest_checked_at).toLocaleString(undefined, {
              day: 'numeric',
              month: 'short',
              hour: '2-digit',
              minute: '2-digit',
            })}
          </time>
        )}
      </div>
      <div className="grow">
        <div className="text-muted-foreground">Known quota · {quota.accounts}</div>
        <div className="font-medium">{text.known}</div>
        {!!quota.total_bytes && (
          <div className="mt-1 h-1 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full bg-primary"
              style={{ width: Math.min(100, (100 * quota.used_bytes) / quota.total_bytes) + '%' }}
            />
          </div>
        )}
      </div>
      <div>
        <div className="text-muted-foreground">Used only · {used_only.accounts}</div>
        <div className="font-medium">{text.usedOnly}</div>
      </div>
      <div>
        <div className="text-muted-foreground">Not checked</div>
        <div className="font-medium">{text.unchecked}</div>
      </div>
      <div className="flex flex-wrap gap-1">
        {Object.entries(data.by_status).map(
          ([s, n]) =>
            s !== 'active' &&
            n > 0 && (
              <button
                key={s}
                onClick={() => onStatus(s)}
                className="rounded-full border bg-background px-2 py-1 capitalize hover:border-primary"
              >
                {n} {s.replace('_', ' ')}
              </button>
            )
        )}
      </div>
    </div>
  )
}
