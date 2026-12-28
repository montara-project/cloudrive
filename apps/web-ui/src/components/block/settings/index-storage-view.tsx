import { formatBytes } from '@cloudrive/shared/lib'
import { Tooltip, TooltipContent, TooltipTrigger } from '@cloudrive/shared/ui'
import { IconInfoCircle } from '@tabler/icons-react'
import { useState } from 'react'

import type { StorageSample } from '@/lib/api/services/sync'

import { Timestamp } from './timestamp'

function MetricLabel({ label, hint }: { label: string; hint: string }) {
  const [open, setOpen] = useState(false)
  return (
    <dt className="flex items-center gap-1 text-xs text-muted-foreground">
      {label}
      <Tooltip open={open} onOpenChange={setOpen}>
        <TooltipTrigger
          type="button"
          aria-label={`About ${label}`}
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-md hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:size-11"
          onClick={(event) => {
            // Radix normally dismisses on click. Allow a tap to show the hint too.
            event.preventDefault()
            setOpen(true)
          }}
        >
          <IconInfoCircle className="size-4" aria-hidden />
        </TooltipTrigger>
        <TooltipContent
          sideOffset={4}
          collisionPadding={8}
          className="max-w-[min(18rem,calc(100vw-1rem))] leading-relaxed"
        >
          {hint}
        </TooltipContent>
      </Tooltip>
    </dt>
  )
}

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
        {[
          [
            'Files across accounts',
            latest.entries.toLocaleString(),
            'Counts each file once for every account that can see it. One file visible to four accounts counts as four.',
          ],
          [
            'Unique files',
            latest.unique_files.toLocaleString(),
            'Counts each Google Drive file ID once across accounts. Files from other providers are counted separately per account.',
          ],
          [
            'Shared across accounts',
            (latest.entries - latest.unique_files).toLocaleString(),
            'Counts extra appearances of the same Google Drive file. One file visible to four accounts adds three here. Sharing it uses no extra Drive storage.',
          ],
          [
            'Estimated index size',
            `≈ ${formatBytes(latest.estimated_bytes)}`,
            'Includes file metadata, account access records and database indexes. This workspace’s share is estimated from its share of indexed entries.',
          ],
        ].map(([label, value, hint]) => (
          <div key={label}>
            <MetricLabel label={label} hint={hint} />
            <dd className="mt-1 text-lg font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-muted-foreground">
        Measured <Timestamp value={latest.measured_at} />. Shared files can appear more than once
        without creating extra copies. Index size measures database space on the server.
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
                title={`${new Date(s.measured_at).toLocaleString()}: ${s.entries.toLocaleString()} files across accounts`}
              >
                <div
                  className="w-full rounded-t-sm bg-primary group-hover:opacity-70"
                  style={{ height: `${(s.entries / peak) * 100}%` }}
                />
              </div>
            ))}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Files across accounts per measured day
          </p>
          <div className="mt-3 max-h-60 overflow-auto">
            <table className="w-full text-left text-xs tabular-nums [&_td]:py-1.5 [&_td]:pr-2 [&_td]:whitespace-nowrap [&_th]:pr-2 [&_th]:whitespace-nowrap [&_th]:font-medium">
              <thead className="text-muted-foreground">
                <tr>
                  <th>Measured</th>
                  <th>Across accounts</th>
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
