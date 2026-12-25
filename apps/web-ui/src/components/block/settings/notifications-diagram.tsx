import { IconBellOff, IconCloudExclamation, IconInbox, IconMail } from '@tabler/icons-react'

import type { Models } from '@/lib/api/models'

import { DAYS, FORECAST, LaneSwitch, type LaneKey } from './notifications-parts'

const LANES: Array<{ key: LaneKey; title: string; sub: string; urgent?: boolean }> = [
  {
    key: 'file_shared',
    title: 'File shared with you',
    sub: 'Someone shares a file or folder with you.',
  },
  { key: 'link_opened', title: 'Link opened', sub: 'A public link you created was viewed.' },
  {
    key: 'storage_alert',
    title: 'Storage almost full',
    sub: 'WS 1 passes 80% of its quota.',
    urgent: true,
  },
  {
    key: 'weekly_digest',
    title: 'Weekly summary',
    sub: 'Files changed and quota forecast, every Monday.',
  },
  { key: 'product_news', title: 'Product news', sub: 'New features and occasional tips.' },
]

const LANE_TOPS = ['9.02%', '21.05%', '33.08%', '45.11%', '57.14%'] as const

export function WeekBoard({
  draft,
  onLaneChange,
  email,
  wsLabel,
  emailCount,
  totalEvents,
  mutedCount,
}: {
  draft: Models.NotificationPrefs
  onLaneChange: (key: LaneKey, value: boolean) => void
  email: string
  wsLabel: string
  emailCount: number
  totalEvents: number
  mutedCount: number
}) {
  const setLane = (key: LaneKey) => (value: boolean) => onLaneChange(key, value)
  return (
    <section className="@container bg-fine-grid-board overflow-hidden rounded-2xl border border-border bg-white p-4 sm:p-6 dark:bg-card">
      {/* Wide: Pen week board (fixed 1192x532 geometry, fluid width) */}
      <div className="relative mx-auto hidden w-full max-w-[1192px] @min-[1080px]:block">
        <div className="relative aspect-[1192/532] w-full">
          <div
            className="absolute top-0 left-[24.33%] h-full w-[58.72%] rounded-lg bg-[#f8fafc]"
            aria-hidden="true"
          />
          <div
            className="absolute top-0 right-0 h-full w-[15.94%] rounded-lg bg-[#f3f9fe]"
            aria-hidden="true"
          />
          <svg
            className="absolute inset-0 h-full w-full"
            viewBox="0 0 1192 532"
            fill="none"
            aria-hidden="true"
            preserveAspectRatio="none"
          >
            <path
              d="M390 8v504m100-504v504m100-504v504m100-504v504m100-504v504m100-504v504"
              stroke="#e2e8f0"
            />
            <path d="M0 108h990" stroke="#eef1f4" />
            <path d="M0 172h990" stroke="#eef1f4" />
            <path d="M0 236h990" stroke="#eef1f4" />
            <path d="M0 300h990" stroke="#eef1f4" />
            <path d="M0 364h1192" stroke="#0f172b" strokeWidth="1.5" />
            <path
              d="M970 76h50c77 0 77 60 77 304"
              stroke="#7f22fe"
              strokeWidth="1.8"
              strokeDasharray="5 4"
              opacity={draft.file_shared ? 1 : 0.25}
            />
            <path
              d="M970 140h50c77 0 77 60 77 240"
              stroke="#0078d4"
              strokeWidth="1.8"
              strokeDasharray="5 4"
              opacity={draft.link_opened ? 1 : 0.25}
            />
            <path
              d="M554 216v164"
              stroke="#c02626"
              strokeWidth="2"
              opacity={draft.storage_alert ? 1 : 0.25}
            />
            <path
              d="M549 372l5 7 5-7"
              stroke="#c02626"
              strokeWidth="2"
              opacity={draft.storage_alert ? 1 : 0.25}
            />
          </svg>

          {DAYS.map((day, i) => (
            <div
              key={day.label}
              className="absolute top-[1.5%] flex w-[8.39%] flex-col"
              style={{ left: `${25.42 + i * 8.39}%` }}
            >
              <span
                className={`font-geist-mono text-[10.5px] font-bold tracking-[0.8px] ${'holiday' in day && day.holiday ? 'text-[#c02626]' : 'text-muted-foreground'}`}
              >
                {day.label}
              </span>
              {'holiday' in day && day.holiday ? (
                <span className="text-[9.5px] text-[#c02626]">{day.holiday}</span>
              ) : null}
            </div>
          ))}
          <span className="absolute top-[1.5%] left-[84.9%] font-geist-mono text-[10.5px] font-bold tracking-[0.8px] whitespace-nowrap text-[#0060ab]">
            MON 28 · 08:00
          </span>

          {LANES.map((lane, i) => (
            <div
              key={lane.key}
              className="absolute left-0 flex w-[22.65%] items-center gap-3"
              style={{ top: LANE_TOPS[i] }}
            >
              <LaneSwitch
                checked={draft[lane.key]}
                onCheckedChange={setLane(lane.key)}
                label={lane.title}
              />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 text-[13px] leading-snug font-bold">
                  <span className="truncate">{lane.title}</span>
                  {lane.urgent && (
                    <span className="shrink-0 rounded-[4px] bg-[#fdecec] px-1 py-px font-geist-mono text-[9px] font-bold text-[#c02626]">
                      URGENT
                    </span>
                  )}
                </p>
                <p className="text-[11.5px] leading-snug text-muted-foreground">{lane.sub}</p>
              </div>
            </div>
          ))}

          {/* Share dots + counts per day */}
          {draft.file_shared &&
            FORECAST.sharesByDay.map((count, day) =>
              Array.from({ length: count }, (_, dot) => (
                <span
                  key={`share-${day}-${dot}`}
                  className="absolute size-3 rounded-full bg-[#7f22fe]"
                  style={{ left: `${25.5 + day * 8.39 + dot * 1.34}%`, top: '13.16%' }}
                  aria-hidden="true"
                />
              ))
            )}
          {LANES[0] &&
            draft.file_shared &&
            FORECAST.sharesByDay.map((count, day) =>
              count > 0 ? (
                <span
                  key={`share-count-${day}`}
                  className="absolute font-geist-mono text-[10px] text-muted-foreground"
                  style={{ left: `${25.5 + day * 8.39}%`, top: '15.79%' }}
                >
                  {count}
                </span>
              ) : null
            )}

          {/* Link-open ticks per day */}
          {draft.link_opened &&
            FORECAST.opensByDay.map((count, day) => (
              <span
                key={`opens-${day}`}
                className="absolute flex items-end gap-[3px]"
                style={{ left: `${25.5 + day * 8.39}%`, top: '24.81%' }}
                aria-hidden="true"
              >
                {Array.from({ length: count }, (_, t) => (
                  <span
                    key={t}
                    className="w-[2px] rounded-full bg-primary"
                    style={{ height: 16 }}
                  />
                ))}
              </span>
            ))}
          {draft.link_opened &&
            FORECAST.opensByDay.map((count, day) => (
              <span
                key={`open-count-${day}`}
                className="absolute font-geist-mono text-[10px] text-muted-foreground"
                style={{ left: `${25.5 + day * 8.39}%`, top: '28.2%' }}
              >
                {count}
              </span>
            ))}

          {/* Storage event */}
          {draft.storage_alert && (
            <>
              <span className="absolute top-[40.6%] left-[46.5%] flex size-6 items-center justify-center rounded-full bg-[#c02626]">
                <IconCloudExclamation className="size-3 text-white" aria-hidden="true" />
              </span>
              <span className="absolute top-[40.79%] left-[48.66%] font-geist-mono text-[10px] font-bold whitespace-nowrap text-[#c02626]">
                14:20 · 80%
              </span>
            </>
          )}
          {!draft.weekly_digest && (
            <span
              className="absolute top-[48.68%] left-[25.5%] h-[18px] w-[6.04%] rounded-[4px] bg-[#94a3b8]/50"
              aria-hidden="true"
            />
          )}
          {!draft.product_news && (
            <span
              className="absolute top-[60.71%] left-[50.5%] h-[18px] w-[5.03%] rounded-[4px] bg-[#94a3b8]/50"
              aria-hidden="true"
            />
          )}

          {mutedCount > 0 && (
            <span className="absolute top-[57.14%] left-[38.59%] flex items-center gap-1.5 rounded-full border border-border bg-white px-2.5 py-1 text-[11.5px] font-bold whitespace-nowrap shadow-xs dark:bg-card">
              <IconBellOff className="size-3 text-muted-foreground" aria-hidden="true" />
              Muted: {mutedCount} {mutedCount === 1 ? 'email' : 'emails'} you won&apos;t get
            </span>
          )}

          <span className="absolute top-[12.22%] left-[85.91%] rounded-full bg-[#f3f9fe] px-2 py-0.5 font-geist-mono text-[10.5px] font-bold whitespace-nowrap text-[#7f22fe] dark:bg-card">
            {FORECAST.sharesByDay.reduce((a, b) => a + b, 0)} shares
          </span>
          <span className="absolute top-[24.25%] left-[85.91%] rounded-full bg-[#f3f9fe] px-2 py-0.5 font-geist-mono text-[10.5px] font-bold whitespace-nowrap text-primary dark:bg-card">
            {FORECAST.opensByDay.reduce((a, b) => a + b, 0)} opens
          </span>

          {/* Inbox row + mail cards */}
          <div className="absolute top-[72.18%] left-0 w-[20.97%]">
            <p className="flex items-center gap-2 text-sm font-extrabold">
              <IconInbox className="size-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{email}</span>
            </p>
            <p className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">
              What actually arrives. Urgent alerts come right away; everything else waits for the
              digest.
            </p>
          </div>

          {draft.storage_alert && (
            <div className="absolute top-[71.43%] left-[41.44%] w-[20.97%] rounded-[10px] border border-[#d6dee8] bg-white p-3 shadow-[0_4px_12px_rgba(15,23,43,0.1)] dark:bg-card">
              <p className="flex items-center gap-1.5">
                <IconMail className="size-3 text-[#c02626]" aria-hidden="true" />
                <span className="rounded-full bg-[#fdecec] px-1.5 py-px font-geist-mono text-[9px] font-bold text-[#c02626]">
                  SENT AT ONCE
                </span>
              </p>
              <p className="mt-1 text-[12.5px] leading-snug font-bold">
                {wsLabel} is 80% full: 5 GB left
              </p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                Wed 23 Dec, 14:20 · forecast full around 31 Jan
              </p>
            </div>
          )}

          {(draft.file_shared || draft.link_opened) && (
            <div className="absolute top-[71.43%] right-0 w-[14.26%] rounded-[10px] border border-[#d6dee8] bg-white p-3 shadow-[0_4px_12px_rgba(15,23,43,0.1)] dark:bg-card">
              <p className="flex items-center gap-1.5">
                <IconMail className="size-3 text-[#0060ab]" aria-hidden="true" />
                <span className="rounded-full bg-[#e3f0fb] px-1.5 py-px font-geist-mono text-[9px] font-bold text-[#0060ab]">
                  WEEKLY DIGEST
                </span>
              </p>
              <p className="mt-1 text-[12.5px] leading-snug font-bold">
                Your week:{' '}
                {draft.file_shared
                  ? `${FORECAST.sharesByDay.reduce((a, b) => a + b, 0)} shares`
                  : ''}
                {draft.file_shared && draft.link_opened ? ', ' : ''}
                {draft.link_opened
                  ? `${FORECAST.opensByDay.reduce((a, b) => a + b, 0)} link opens`
                  : ''}
              </p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                Mon 28 Dec, 08:00 · one email
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Narrow: lanes as a plain toggle list */}
      <div className="mx-auto flex w-full max-w-[640px] flex-col gap-1 @min-[1080px]:hidden">
        {LANES.map((lane) => (
          <div
            key={lane.key}
            className="flex items-center gap-3 border-b border-border/60 py-3 last:border-0"
          >
            <LaneSwitch
              checked={draft[lane.key]}
              onCheckedChange={setLane(lane.key)}
              label={lane.title}
            />
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 text-[13px] font-bold">
                {lane.title}
                {lane.urgent && (
                  <span className="rounded-[4px] bg-[#fdecec] px-1 py-px font-geist-mono text-[9px] font-bold text-[#c02626]">
                    URGENT
                  </span>
                )}
              </p>
              <p className="text-[11.5px] text-muted-foreground">{lane.sub}</p>
            </div>
          </div>
        ))}
        <p className="pt-2 text-[12.5px] leading-relaxed text-muted-foreground">
          {emailCount} emails that week from {totalEvents} events will reach {email}.
          {mutedCount > 0 ? ` ${mutedCount} muted.` : ''}
        </p>
      </div>
    </section>
  )
}
