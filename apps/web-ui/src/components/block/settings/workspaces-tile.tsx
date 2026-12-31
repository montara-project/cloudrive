import { cn } from '@cloudrive/shared/lib'
import { IconArrowRight, IconCheck, IconUsers } from '@tabler/icons-react'

import type { StorageSummary } from '@/lib/api/services/types/storage-account'

import { capacityCells, capacityLabel, capacityPair } from './workspaces-parts'

export const columns =
  'grid items-center grid-cols-[1fr_auto] gap-y-3 px-4 @min-[900px]:grid-cols-[25.5%_11.3%_33.8%_1fr_auto] @min-[900px]:px-5'

export function WorkspaceRow({
  name,
  selected,
  current,
  summary,
  failed,
  unit,
  count,
  onSelect,
  onSwitch,
}: {
  name: string
  selected: boolean
  current: boolean
  summary?: StorageSummary
  failed: boolean
  unit: number
  count?: number
  onSelect: () => void
  onSwitch: () => void
}) {
  const total = summary?.quota.total_bytes ?? 0
  const used = summary?.quota.used_bytes ?? 0
  return (
    <li
      className={cn(
        columns,
        'relative py-4 hover:bg-muted/50',
        total ? 'min-h-[90px]' : 'min-h-[76px]',
        selected && 'bg-[#eff6ff] dark:bg-sky-950/50'
      )}
    >
      <label className="flex min-w-0 cursor-pointer items-center gap-3 pr-3 font-extrabold after:absolute after:inset-0">
        <input
          type="radio"
          name="workspace-review"
          className="size-[17px] shrink-0 accent-[#0078d4]"
          checked={selected}
          onChange={onSelect}
        />
        {name}
      </label>
      <span className="flex items-center gap-2 font-bold">
        <IconUsers size={16} className="text-muted-foreground" />
        {count ?? '—'}
        <span className="sr-only"> members</span>
      </span>
      <div className="col-span-full text-sm text-muted-foreground @min-[900px]:col-span-1 @min-[900px]:pr-8">
        {total > 0 ? (
          <div
            aria-hidden
            className="grid max-w-[323px] grid-flow-col grid-cols-[repeat(25,minmax(0,1fr))] grid-rows-4 gap-[3px]"
          >
            {capacityCells(used, total, unit).map((fraction, i) => (
              <span
                key={i}
                className="aspect-square overflow-hidden rounded-[2px] bg-[#deebf8] dark:bg-slate-700"
              >
                <span
                  className="block h-full bg-[#208ce6]"
                  style={{ width: fraction * 100 + '%' }}
                />
              </span>
            ))}
          </div>
        ) : failed ? (
          'Storage unavailable'
        ) : !summary ? (
          'Loading…'
        ) : summary.accounts_total ? (
          'No limit reported'
        ) : (
          'No storage connected'
        )}
      </div>
      <div className="pr-2">
        {total > 0 ? (
          <>
            <p className="font-extrabold">{capacityPair(used, total)}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {Math.round((used / total) * 100)}% used · {capacityLabel(Math.max(0, total - used))}{' '}
              free
            </p>
          </>
        ) : (
          '—'
        )}
      </div>
      {current ? (
        <span className="flex items-center justify-end gap-1 text-sm font-bold text-primary">
          <IconCheck size={16} />
          Current
        </span>
      ) : (
        <button
          type="button"
          className="relative flex h-11 cursor-pointer items-center justify-end gap-1.5 font-extrabold text-primary hover:underline"
          onClick={onSwitch}
          aria-label={'Switch to ' + name}
        >
          Switch
          <IconArrowRight size={16} />
        </button>
      )}
    </li>
  )
}
