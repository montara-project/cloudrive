import { formatBytes } from '@cloudrive/shared/lib'
import { useState } from 'react'

import type { CapacitySample } from '@/lib/api/dtos/manager-capacity'

import { trend } from './overview-model'
import { day } from './parts'

export default function TrendChart({ samples, name }: { samples: CapacitySample[]; name: string }) {
  const [active, setActive] = useState<number>()
  if (!samples.length)
    return <p className="text-muted-foreground">No history yet. One measurement is kept per day.</p>
  const { min, max, points } = trend(samples)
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
        <span>Space used</span>
        <span role="status" className="tabular-nums text-foreground">
          {day((shown ?? last).sample.day)}: {formatBytes((shown ?? last).sample.used_bytes)}
          {(shown ?? last).sample.partial && ' or more'}
        </span>
      </figcaption>
      <div className="flex gap-2">
        <div className="flex w-16 shrink-0 flex-col justify-between text-right text-xs text-muted-foreground tabular-nums">
          <span>{formatBytes(max)}</span>
          <span>{formatBytes(min)}</span>
        </div>
        <div
          role="slider"
          tabIndex={0}
          aria-label={`Space used by ${name} over time`}
          aria-valuemin={0}
          aria-valuemax={points.length - 1}
          aria-valuenow={active ?? points.length - 1}
          aria-valuetext={`${day((shown ?? last).sample.day)}, ${formatBytes((shown ?? last).sample.used_bytes)}`}
          className="relative h-32 min-w-0 flex-1 touch-pan-y border-y focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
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
            <polyline
              points={points.map(({ x, y }) => `${x},${y}`).join(' ')}
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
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
      <div className="flex justify-between pl-18 text-xs text-muted-foreground">
        <span>{day(samples[0].day)}</span>
        {samples.length > 1 && <span>{day(samples[samples.length - 1].day)}</span>}
      </div>
      <details>
        <summary className="cursor-pointer py-1 text-xs text-muted-foreground">
          Show as a table
        </summary>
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
      </details>
    </figure>
  )
}
