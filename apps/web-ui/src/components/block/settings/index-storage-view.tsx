import { formatBytes } from '@cloudrive/shared/lib'

import type { StorageSample } from '@/lib/api/services/sync'

import { Timestamp } from './timestamp'

export function StorageView({ samples }: { samples: StorageSample[] }) {
  const latest = samples.at(-1)
  if (!latest)
    return (
      <p className="text-muted-foreground">
        Not measured yet. The first measurement runs automatically after indexing starts.
      </p>
    )
  const peak = Math.max(1, ...samples.map((s) => s.entries))
  return (
    <>
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Object.entries({
          'Indexed entries': latest.entries.toLocaleString(),
          'Unique files': latest.unique_files.toLocaleString(),
          'Duplicate entries': (latest.entries - latest.unique_files).toLocaleString(),
          'Estimated index size': `≈ ${formatBytes(latest.estimated_bytes)}`,
        }).map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-muted-foreground">
        Measured <Timestamp value={latest.measured_at} />. Size is this workspace’s estimated share
        of the search index in the database, including its lookup indexes. It is not the size of
        your files. Duplicates are the same Google file seen through more than one account.
      </p>
      {samples.length > 1 && (
        <details>
          <summary className="cursor-pointer py-1 font-medium">
            Trend over {samples.length} measured days
          </summary>
          <div aria-hidden className="mt-2 flex h-16 items-end gap-0.5 border-b">
            {samples.map((s) => (
              <div
                key={s.measured_at}
                className="group flex h-full max-w-6 min-w-0 flex-1 items-end"
                title={`${new Date(s.measured_at).toLocaleString()}: ${s.entries.toLocaleString()} entries`}
              >
                <div
                  className="w-full rounded-t-sm bg-primary group-hover:opacity-70"
                  style={{ height: `${(s.entries / peak) * 100}%` }}
                />
              </div>
            ))}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">Indexed entries per measured day</p>
          <div className="mt-3 max-h-60 overflow-auto">
            <table className="w-full text-left text-xs tabular-nums [&_td]:py-1.5 [&_td]:pr-2 [&_td]:whitespace-nowrap [&_th]:pr-2 [&_th]:whitespace-nowrap [&_th]:font-medium">
              <thead className="text-muted-foreground">
                <tr>
                  <th>Measured</th>
                  <th>Entries</th>
                  <th>Unique</th>
                  <th>Est. size</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {[...samples].reverse().map((s) => (
                  <tr key={s.measured_at}>
                    <td>{new Date(s.measured_at).toLocaleDateString()}</td>
                    <td>{s.entries.toLocaleString()}</td>
                    <td>{s.unique_files.toLocaleString()}</td>
                    <td>{formatBytes(s.estimated_bytes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </>
  )
}
