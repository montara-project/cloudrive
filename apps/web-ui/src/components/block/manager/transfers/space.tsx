import { formatBytes } from '@cloudrive/shared/lib'
import { BusyLabel } from '@cloudrive/shared/ui'
import { useQuery } from '@tanstack/react-query'

import { parsePoolRef } from '@/lib/api/pool-ref'
import { capacityQueries } from '@/lib/api/queries/manager-capacity'

import { when } from '../parts'
import { Problem } from './parts'
import { destinationSpace, freedNote, projectedUsage, remaining, unknownSpace } from './totals'

/** Space at both ends of a transfer, shown before anything is approved. */
export function Space({
  wsId,
  source,
  destination,
  google,
  move,
  bytes,
  exact,
  scan,
}: {
  wsId: string
  source: string
  destination: string
  /** The source is Google Drive. */
  google: boolean
  move: boolean
  bytes: number
  exact: boolean
  scan?: { bytes: number | null; at: string }
}) {
  const query = useQuery(capacityQueries.overview(wsId))
  const find = (id: string) => query.data?.accounts.find((a) => a.account_id === id)
  const [from, to] = [find(source), find(destination)]
  const space = destinationSpace(to, scan)
  const projection = exact && projectedUsage(from, to, bytes, move)
  const short = !!space && bytes > space.bytes
  const unknown = query.isPending ? (
    <BusyLabel>Loading…</BusyLabel>
  ) : query.isError ? (
    'Unknown'
  ) : (
    unknownSpace(to)
  )
  const pool = !!parsePoolRef(destination)
  const rows = [
    {
      label: 'Available at destination',
      value: space ? formatBytes(space.bytes) : pool ? 'Depends on the pool' : unknown,
      note: space
        ? `After the reserve and uploads in progress. Measured ${when(space.at)}.`
        : pool &&
          'The pool picks an account with room for each file. Files that do not fit are not copied.',
    },
    {
      label: 'Left after the transfer',
      value: space ? remaining(space.bytes, bytes, exact) : 'Unknown',
      note: space && !exact && 'Items without a known size are not counted yet.',
      alert: short,
    },
    {
      label: 'Freed at source right away',
      value: formatBytes(0),
      note: freedNote(move, google),
    },
  ]
  return (
    <section aria-label="Storage space" className="space-y-2 rounded-lg border p-3 text-sm">
      <dl className="grid gap-3 sm:grid-cols-3">
        {rows.map(({ label, value, note, alert }) => (
          <div key={label} className="min-w-0 wrap-anywhere">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className={alert ? 'font-medium text-destructive' : 'font-medium'}>{value}</dd>
            {note && <dd className="text-xs text-muted-foreground">{note}</dd>}
          </div>
        ))}
      </dl>
      {projection && (
        <p className="text-xs">
          Estimated usage
          {move && (google ? ' after emptying source Trash' : ' after old versions expire')} ·
          Source {projection.source.map((n) => formatBytes(n)).join(' → ')} · Destination{' '}
          {projection.destination.map((n) => formatBytes(n)).join(' → ')}
        </p>
      )}
      {short && (
        <p role="alert" className="text-destructive">
          This exceeds the available space after reserves. Files that do not fit stay at the source.
        </p>
      )}
      {!!from && !!to && from.quota_group === to.quota_group && (
        <p className="text-xs text-muted-foreground">Both accounts share one storage limit.</p>
      )}
      {query.isError && !space && !pool && (
        <Problem error={query.error} retry={() => void query.refetch()} />
      )}
    </section>
  )
}
