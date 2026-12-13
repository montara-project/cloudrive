import { cn } from '@cloudrive/shared/lib'
import { Switch } from '@cloudrive/shared/ui'
import { IconCheck } from '@tabler/icons-react'

import type { Models } from '@/lib/api/models'

export type LaneKey =
  | 'file_shared'
  | 'link_opened'
  | 'storage_alert'
  | 'weekly_digest'
  | 'product_news'

export const DEFAULT_PREFS: Models.NotificationPrefs = {
  file_shared: true,
  link_opened: true,
  storage_alert: true,
  weekly_digest: false,
  product_news: false,
  digest: 'weekly',
}

/** Forecast events for the week of 21 Dec — the Pen board's illustrative
 *  numbers, summed live from the enabled lanes so the inbox count, mail
 *  subjects and digest preview react to the toggles. They are a forecast
 *  model, not stored analytics. */
export const FORECAST: {
  sharesByDay: number[]
  opensByDay: number[]
  storageEvents: number
  weeklySummary: number
  productNews: number
} = {
  sharesByDay: [2, 1, 3, 1, 2, 0, 0],
  opensByDay: [8, 12, 9, 14, 10, 4, 4],
  storageEvents: 1,
  weeklySummary: 0,
  productNews: 0,
} as const

export const DAYS = [
  { label: 'MON 21' },
  { label: 'TUE 22' },
  { label: 'WED 23' },
  { label: 'THU 24' },
  { label: 'FRI 25', holiday: 'Christmas' },
  { label: 'SAT 26' },
  { label: 'SUN 27' },
] as const

export function resolvePrefs(prefs?: Models.NotificationPrefs | null): Models.NotificationPrefs {
  return { ...DEFAULT_PREFS, ...prefs }
}

export function samePrefs(a: Models.NotificationPrefs, b: Models.NotificationPrefs): boolean {
  return (
    a.file_shared === b.file_shared &&
    a.link_opened === b.link_opened &&
    a.storage_alert === b.storage_alert &&
    a.weekly_digest === b.weekly_digest &&
    a.product_news === b.product_news &&
    a.digest === b.digest
  )
}

/** Inbox email count for the forecast week, from enabled lanes + digest cadence. */
export function inboxEmailCount(prefs: Models.NotificationPrefs): number {
  const urgent = prefs.storage_alert ? FORECAST.storageEvents : 0
  const digestEvents =
    (prefs.file_shared ? FORECAST.sharesByDay.reduce((a, b) => a + b, 0) : 0) +
    (prefs.link_opened ? FORECAST.opensByDay.reduce((a, b) => a + b, 0) : 0) +
    (prefs.weekly_digest ? FORECAST.weeklySummary : 0) +
    (prefs.product_news ? FORECAST.productNews : 0)
  const bundled =
    prefs.digest === 'immediately'
      ? digestEvents
      : prefs.digest === 'daily'
        ? FORECAST.sharesByDay.reduce(
            (days, shares, i) =>
              days +
              ((prefs.file_shared && shares > 0) ||
              (prefs.link_opened && FORECAST.opensByDay[i] > 0)
                ? 1
                : 0),
            0
          ) + (prefs.weekly_digest || prefs.product_news ? 1 : 0)
        : digestEvents > 0
          ? 1
          : 0
  return urgent + bundled
}

/** Non-urgent digest emails for a cadence — what the option cards show
 *  (urgent storage alerts always arrive immediately, counted separately). */
export function digestOptionCount(
  prefs: Models.NotificationPrefs,
  digest: Models.NotificationDigest
): number {
  const urgent = prefs.storage_alert ? FORECAST.storageEvents : 0
  return Math.max(0, inboxEmailCount({ ...prefs, digest }) - urgent)
}

export function LaneSwitch({
  checked,
  onCheckedChange,
  label,
}: {
  checked: boolean
  onCheckedChange: (value: boolean) => void
  label: string
}) {
  return (
    <Switch
      checked={checked}
      onCheckedChange={onCheckedChange}
      aria-label={label}
      className="h-5 w-9 shrink-0 data-[state=checked]:bg-primary data-[state=unchecked]:bg-[#cbd5e1] [&_[data-slot=switch-thumb]]:size-4"
    />
  )
}

export function EnvelopeTicks({
  count,
  active,
  className,
}: {
  count: number
  active: boolean
  className?: string
}) {
  const ticks = Math.min(count, 71)
  return (
    <div
      className={cn('flex h-[14px] items-end gap-[3px] overflow-hidden', className)}
      aria-hidden="true"
    >
      {Array.from({ length: ticks }, (_, i) => (
        <span
          key={i}
          className={cn('w-[2px] rounded-full', active ? 'bg-primary' : 'bg-[#94a3b8]/60')}
          style={{ height: `${6 + ((i * 7) % 9)}px` }}
        />
      ))}
    </div>
  )
}

export function DigestRadioMark({ active }: { active: boolean }) {
  return (
    <span
      className={cn(
        'flex size-[18px] shrink-0 items-center justify-center rounded-full border-2',
        active ? 'border-primary bg-primary' : 'border-muted-foreground/50 bg-transparent'
      )}
      aria-hidden="true"
    >
      {active && <IconCheck className="size-3 text-white" strokeWidth={3} />}
    </span>
  )
}
