import { formatBytes } from '@cloudrive/shared/lib'
import { IconTable, IconChartLine } from '@tabler/icons-react'
import { useId, useState } from 'react'

import type { CapacitySample, CapacityAccount } from '@/lib/api/dtos/manager-capacity'

import { trend } from './overview-model'

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { dateStyle: 'medium', timeZone: 'UTC' })

export default function TrendChart({
  samples,
  name,
  account,
}: {
  account: CapacityAccount
  samples: CapacitySample[]
  name: string
}) {
  const [table, setTable] = useState(false)
  const gradient = useId()
  const [active, setActive] = useState<number>()
  if (!samples?.length)
    return <p className="text-muted-foreground">No history yet. One measurement is kept per day.</p>
  const { min, max, points } = trend(samples)
  const limit = account.total_bytes === null ? null : account.total_bytes - account.reserve_bytes
  const reserve = limit === null ? null : (100 * (max - limit)) / (max - min)
  const line = points.map(({ x, y }) => x + ',' + y).join(' ')
  const shown = active === undefined ? undefined : points[active]
  const last = points[points.length - 1]
  const nearest = (event: React.PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    const x = ((event.clientX - box.left) / box.width) * 100
    setActive(
      points.reduce(
        (best, point, i) => (Math.abs(point.x - x) < Math.abs(points[best].x - x) ? i : best),
        0
      )
    )
  }
  return (
    <figure className="space-y-2">
      <figcaption className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
        <span role="status" className="tabular-nums text-foreground">
          {day((shown ?? last).sample.day)}: {formatBytes((shown ?? last).sample.used_bytes)}
          {(shown ?? last).sample.partial && ' or more'}
        </span>
        <button
          className="flex items-center gap-1 font-bold text-primary"
          onClick={() => setTable(!table)}
        >
          {table ? (
            <>
              <IconChartLine size={16} />
              Show chart
            </>
          ) : (
            <>
              <IconTable size={16} />
              Show as table
            </>
          )}
        </button>
      </figcaption>
      {table ? (
        <div className="max-h-52 overflow-auto rounded-lg border">
          <table className="w-full text-left text-xs tabular-nums">
            <thead className="text-muted-foreground">
              <tr>
                <th className="p-2">Day</th>
                <th className="p-2">Used</th>
                <th className="p-2">In Trash</th>
              </tr>
            </thead>
            <tbody>
              {[...samples].reverse().map((sample) => (
                <tr key={sample.day} className="border-t">
                  <td className="p-2">{day(sample.day)}</td>
                  <td className="p-2">
                    {formatBytes(sample.used_bytes)}
                    {sample.partial && ' or more'}
                  </td>
                  <td className="p-2">{formatBytes(sample.trash_bytes)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          <div className="flex gap-3 pt-4 pr-2">
            <div className="relative w-14 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
              {[0, 1, 2, 3, 4].map((i) => (
                <span
                  key={i}
                  className="absolute right-0 -translate-y-1/2 whitespace-nowrap"
                  style={{ top: i * 25 + '%' }}
                >
                  {formatBytes(max - ((max - min) * i) / 4)}
                </span>
              ))}
            </div>
            <div
              role="slider"
              tabIndex={0}
              aria-label={`Space used by ${name} over time`}
              aria-valuemin={0}
              aria-valuemax={points.length - 1}
              aria-valuenow={shown ? active : points.length - 1}
              aria-valuetext={`${day((shown ?? last).sample.day)}, ${formatBytes((shown ?? last).sample.used_bytes)}`}
              className="relative h-40 min-w-0 flex-1 touch-pan-y border-y focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              onPointerMove={nearest}
              onPointerDown={nearest}
              onPointerLeave={() => setActive(undefined)}
              onBlur={() => setActive(undefined)}
              onKeyDown={(event) => {
                const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
                if (!step) return
                event.preventDefault()
                const next = (active ?? points.length - 1) + step
                setActive(Math.min(points.length - 1, Math.max(0, next)))
              }}
            >
              <svg
                aria-hidden
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                className="absolute inset-0 size-full overflow-visible text-primary"
              >
                <defs>
                  <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
                    <stop stopColor="currentColor" stopOpacity=".18" />
                    <stop offset="1" stopColor="currentColor" stopOpacity=".04" />
                  </linearGradient>
                </defs>
                {[25, 50, 75].map((y) => (
                  <line
                    key={y}
                    x1={0}
                    x2={100}
                    y1={y}
                    y2={y}
                    stroke="var(--border)"
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
                {points.length > 1 && (
                  <polygon points={'0,100 ' + line + ' 100,100'} fill={'url(#' + gradient + ')'} />
                )}
                <polyline
                  points={line}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
              {account.reserve_bytes > 0 && reserve !== null && reserve >= 0 && reserve <= 100 && (
                <span
                  className="absolute inset-x-0 border-t border-dashed border-amber-500"
                  style={{ top: reserve + '%' }}
                >
                  <span
                    className={
                      'absolute left-1 text-xs font-bold text-amber-800 dark:text-amber-300 ' +
                      (reserve > 12 ? 'bottom-1' : 'top-1')
                    }
                  >
                    {formatBytes(account.reserve_bytes)} reserve
                  </span>
                </span>
              )}
              {shown && (
                <span
                  aria-hidden
                  className="absolute inset-y-0 w-px bg-border"
                  style={{ left: `${shown.x}%` }}
                />
              )}
              <span
                aria-hidden
                className="absolute size-2.5 -translate-1/2 rounded-full bg-primary ring-2 ring-card"
                style={{ left: `${(shown ?? last).x}%`, top: `${(shown ?? last).y}%` }}
              />
            </div>
          </div>
          <div
            className={
              'flex pl-[66px] ' +
              (samples.length === 1 ? 'justify-center' : 'justify-between') +
              ' pt-1 text-xs text-muted-foreground'
            }
          >
            {Array.from({ length: Math.min(5, samples.length) }, (_, i) => {
              const first = Date.parse(samples[0].day)
              const stamp =
                first +
                ((Date.parse(last.sample.day) - first) * i) /
                  Math.max(1, Math.min(4, samples.length - 1))
              return (
                <span className={samples.length >= 5 && i % 2 ? 'max-sm:hidden' : ''} key={i}>
                  {new Date(stamp).toLocaleDateString('en-US', {
                    month: 'short',
                    day: 'numeric',
                    timeZone: 'UTC',
                  })}
                </span>
              )
            })}
          </div>
        </>
      )}
    </figure>
  )
}
