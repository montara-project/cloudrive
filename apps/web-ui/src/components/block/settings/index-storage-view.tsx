import { formatBytes } from '@cloudrive/shared/lib'
import { Tooltip, TooltipContent, TooltipTrigger } from '@cloudrive/shared/ui'
import { IconInfoCircle } from '@tabler/icons-react'
import { useId, useState } from 'react'

import type { StorageSample } from '@/lib/api/services/sync'

function MetricLabel({ label, hint }: { label: string; hint: string }) {
  const [open, setOpen] = useState(false)
  return (
    <dt className="flex items-center gap-1 text-sm font-bold text-muted-foreground">
      {label === 'Estimated index size' ? 'Est. index size' : label}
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
  return (
    <>
      <dl className="grid grid-cols-2 gap-y-3 @min-[550px]:flex @min-[550px]:justify-between @min-[550px]:divide-x">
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
            formatBytes(latest.estimated_bytes),
            'Includes file metadata, account access records and database indexes. This workspace’s share is estimated from its share of indexed entries.',
          ],
        ].map(([label, value, hint]) => (
          <div
            key={label}
            className="pr-2 last:pr-0 @min-[550px]:grow @min-[550px]:px-4 @min-[550px]:first:pl-0 @min-[550px]:last:grow-0"
          >
            <MetricLabel label={label} hint={hint} />
            <dd className="text-[24px] leading-9 font-black tracking-tight tabular-nums">
              {value}
            </dd>
          </div>
        ))}
      </dl>
      <p className="flex gap-1.5 text-sm text-muted-foreground">
        <IconInfoCircle size={16} className="mt-0.5 shrink-0" />
        Index size measures search data, not the space your files use.
      </p>
    </>
  )
}

const day = 86400000
const count = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })
export function Trend({ samples }: { samples: StorageSample[] }) {
  const id = useId()
  const end = Math.floor(new Date().getTime() / day)
  const points = samples
    .map((s) => ({ ...s, x: 6 + Math.floor(Date.parse(s.measured_at) / day) - end }))
    .filter((s) => s.x >= 0 && s.x <= 6)
  const values = points.map((p) => p.entries)
  const min = values.length ? Math.min(...values) : 0
  const max = Math.max(0, ...values)
  const unit = 10 ** Math.floor(Math.log10(Math.max(1, max - min, max / 10)))
  const bottom = Math.floor(min / unit) * unit
  const step = Math.max(unit, Math.ceil((max - bottom) / (2 * unit)) * unit)
  const y = (v: number) => 78 - (72 * (v - bottom)) / (step * 2)
  const line = points.map((p) => p.x * 66 + ',' + y(p.entries)).join(' ')
  return (
    <details className="min-w-0 border-t pt-5 @min-[980px]:border-t-0 @min-[980px]:border-l @min-[980px]:pt-0 @min-[980px]:pl-6">
      <summary className="block cursor-pointer list-none" title="Show measurement history">
        <span className="flex justify-between font-extrabold">
          Files across accounts
          <span className="text-sm font-bold text-muted-foreground">Last 7 days</span>
        </span>
        {points.length ? (
          <svg
            viewBox="0 0 470 110"
            className="mt-2 w-full text-muted-foreground"
            role="img"
            aria-label="Files across accounts over the last seven days. Expand for all measurements."
          >
            <defs>
              <linearGradient id={id} x2="0" y2="1">
                <stop stopColor="#0787ff" stopOpacity=".18" />
                <stop offset="1" stopColor="#0787ff" stopOpacity=".02" />
              </linearGradient>
            </defs>
            <g transform="translate(48 4)" fontSize="12" fill="currentColor">
              {[bottom, bottom + step, bottom + 2 * step].map((v) => (
                <g key={v}>
                  <path d={`M-6 ${y(v)}h408`} stroke="var(--border)" />
                  <text x="-48" y={y(v) + 4}>
                    {count.format(v).toLowerCase()}
                  </text>
                </g>
              ))}
              {Array.from({ length: 7 }, (_, i) => {
                const date = new Date((end - 6 + i) * day)
                return (
                  <text key={i} x={i * 66} y={101} textAnchor="middle">
                    {date.toLocaleDateString('en-US', {
                      day: 'numeric',
                      month: i === 0 || date.getUTCDate() === 1 ? 'short' : undefined,
                      timeZone: 'UTC',
                    })}
                  </text>
                )
              })}
              <polygon
                points={`${points[0].x * 66},78 ${line} ${points.at(-1)!.x * 66},78`}
                fill={`url(#${id})`}
              />
              <polyline points={line} stroke="#0787ff" strokeWidth="2.3" fill="none" />
              {points.map((p, i) => (
                <circle
                  key={p.measured_at}
                  cx={p.x * 66}
                  cy={y(p.entries)}
                  r="3.4"
                  fill={i === points.length - 1 ? '#0787ff' : 'var(--background)'}
                  stroke="#0787ff"
                  strokeWidth="2"
                >
                  <title>{p.entries.toLocaleString() + ' entries'}</title>
                </circle>
              ))}
            </g>
          </svg>
        ) : (
          <span className="block pt-6 text-muted-foreground">No measurements this week.</span>
        )}
      </summary>
      <div className="mt-3 max-h-60 overflow-auto">
        <table className="w-full text-left text-xs tabular-nums [&_td]:py-1.5 [&_td]:pr-2">
          <thead>
            <tr>
              <th>Measured (UTC)</th>
              <th>Entries</th>
              <th>Unique</th>
              <th>Est. size</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {[...samples].reverse().map((s) => (
              <tr key={s.measured_at}>
                <td>{s.measured_at.slice(0, 10)}</td>
                <td>{s.entries.toLocaleString()}</td>
                <td>{s.unique_files.toLocaleString()}</td>
                <td>{formatBytes(s.estimated_bytes)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  )
}
