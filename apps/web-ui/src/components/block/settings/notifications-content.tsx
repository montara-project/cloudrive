import { Button } from '@cloudrive/shared/ui'
import { useMutation } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'

import type { Models } from '@/lib/api/models'

import { useSession, SESSION_QUERY_KEY } from '@/hooks/use-session'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { services } from '@/lib/api/services'
import { setStoredUser } from '@/lib/auth/token-storage'
import { getQueryClient } from '@/lib/providers/query-client'

import { WeekBoard } from './notifications-diagram'
import {
  FORECAST,
  digestOptionCount,
  inboxEmailCount,
  resolvePrefs,
  samePrefs,
  type LaneKey,
} from './notifications-parts'

/**
 * Settings — Notifications (Redesign): a forecast week board. Lanes toggle
 * which events reach the inbox; the digest cadence bundles the rest. Counts
 * are the Pen forecast model (last 4 weeks), recomputed live from the draft
 * toggles — saving persists prefs via PATCH /v1/me notification_prefs.
 */
export default function NotificationsContent() {
  const { data: session, isLoading } = useSession()
  const user = session?.user
  const { workspace } = useWorkspaceContext()
  const wsLabel = workspace?.name ?? workspace?.slug ?? 'WS 1'

  const saved = useMemo(() => resolvePrefs(user?.notification_prefs), [user])
  const [draft, setDraft] = useState<Models.NotificationPrefs>(saved)
  const [seededFor, setSeededFor] = useState(JSON.stringify(saved))
  const savedKey = JSON.stringify(saved)
  if (savedKey !== seededFor) {
    setSeededFor(savedKey)
    setDraft((prev) => (samePrefs(prev, saved) ? saved : prev))
  }

  const dirty = !samePrefs(draft, saved)
  const totalEvents =
    FORECAST.sharesByDay.reduce((a, b) => a + b, 0) +
    FORECAST.opensByDay.reduce((a, b) => a + b, 0) +
    FORECAST.storageEvents +
    FORECAST.weeklySummary +
    FORECAST.productNews
  const emailCount = inboxEmailCount(draft)
  const mutedCount =
    totalEvents -
    ((draft.file_shared ? FORECAST.sharesByDay.reduce((a, b) => a + b, 0) : 0) +
      (draft.link_opened ? FORECAST.opensByDay.reduce((a, b) => a + b, 0) : 0) +
      (draft.storage_alert ? FORECAST.storageEvents : 0) +
      (draft.weekly_digest ? FORECAST.weeklySummary : 0) +
      (draft.product_news ? FORECAST.productNews : 0))

  const save = useMutation({
    mutationFn: async (prefs: Models.NotificationPrefs) => {
      const base = {
        first_name: user?.first_name ?? '',
        last_name: user?.last_name ?? '',
        job_title: user?.job_title ?? '',
        bio: user?.bio ?? '',
        phone: user?.phone ?? '',
      }
      const res = await services.user.updateMe({ ...base, notification_prefs: prefs })
      return res.data
    },
    onSuccess: (updated) => {
      const qc = getQueryClient()
      qc.setQueryData(SESSION_QUERY_KEY, (prev: unknown) => {
        const s = prev as { user?: unknown } | null | undefined
        return s?.user ? { ...s, user: updated } : prev
      })
      setStoredUser(updated)
      toast.success('Notification preferences saved')
    },
    onError: () => toast.error('Could not save preferences. Try again.'),
  })

  const setLane = (key: LaneKey) => (value: boolean) =>
    setDraft((prev) => ({ ...prev, [key]: value }))

  if (isLoading && !user) {
    return (
      <div className="flex w-full max-w-[1240px] flex-col gap-5 pt-6 pb-8">
        <div className="rounded-2xl border border-border bg-card px-6 py-16 text-center">
          <span className="inline-block size-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        </div>
      </div>
    )
  }

  if (!user) {
    return (
      <div className="flex w-full max-w-[1240px] flex-col gap-5 pt-6 pb-8">
        <div className="rounded-2xl border border-border bg-card px-6 py-16 text-center text-sm text-muted-foreground">
          Could not load your notification preferences.
        </div>
      </div>
    )
  }

  return (
    <div className="flex w-full max-w-[1240px] flex-col gap-5 pt-6 pb-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1.5">
          <p className="text-xs text-muted-foreground">
            Settings&nbsp;&nbsp;/&nbsp;&nbsp;Account&nbsp;&nbsp;/&nbsp;&nbsp;Notifications
          </p>
          <h2 className="font-nunito text-[26px] leading-[1.15] font-extrabold tracking-tight text-foreground">
            Notifications
          </h2>
          <p className="text-[13.5px] leading-relaxed text-muted-foreground">
            Choose which events reach your inbox, and how often. Below is the week of 21 Dec,
            forecast from your last 4 weeks.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-3 rounded-[14px] border border-border bg-card px-4 py-2.5 shadow-xs">
          <span className="font-nunito text-[34px] leading-none font-extrabold text-primary">
            {emailCount}
          </span>
          <span className="flex flex-col leading-tight">
            <span className="text-[13px] font-bold">emails that week</span>
            <span className="text-xs text-muted-foreground">from {totalEvents} events</span>
          </span>
        </div>
      </header>

      <WeekBoard
        draft={draft}
        onLaneChange={(key, value) => setLane(key)(value)}
        email={user.email}
        wsLabel={wsLabel}
        emailCount={emailCount}
        totalEvents={totalEvents}
        mutedCount={mutedCount}
      />

      {/* Digest cadence */}
      <section className="flex flex-col gap-6 rounded-2xl border border-border bg-card p-6 shadow-xs lg:flex-row lg:items-center">
        <div className="flex w-full max-w-[290px] flex-col gap-1">
          <h3 className="font-nunito text-[17px] font-bold">Email digest</h3>
          <p className="text-[12.5px] leading-relaxed text-muted-foreground">
            How often non-urgent notifications are bundled into one email. Urgent alerts always
            arrive immediately.
          </p>
        </div>
        <div
          className="grid flex-1 gap-3 sm:grid-cols-3"
          role="radiogroup"
          aria-label="Digest cadence"
        >
          <DigestOption
            title="Immediately"
            sub="One email per event"
            count={digestOptionCount(draft, 'immediately')}
            ticks={71}
            active={draft.digest === 'immediately'}
            onSelect={() => setDraft((p) => ({ ...p, digest: 'immediately' }))}
          />
          <DigestOption
            title="Daily"
            sub="08:00 on days with activity"
            count={digestOptionCount(draft, 'daily')}
            ticks={10}
            active={draft.digest === 'daily'}
            onSelect={() => setDraft((p) => ({ ...p, digest: 'daily' }))}
          />
          <DigestOption
            title="Weekly"
            sub="Mondays at 08:00"
            count={digestOptionCount(draft, 'weekly')}
            ticks={1}
            active={draft.digest === 'weekly'}
            onSelect={() => setDraft((p) => ({ ...p, digest: 'weekly' }))}
          />
        </div>
      </section>

      <footer className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 text-[12.5px] leading-relaxed text-muted-foreground">
          Counts are a forecast from your last 4 weeks. Changes apply to emails sent after you save.
        </p>
        <div className="flex shrink-0 items-center gap-2.5">
          <Button
            variant="outline"
            className="h-10 rounded-full px-[18px] text-sm font-semibold"
            disabled={!dirty || save.isPending}
            onClick={() => setDraft(saved)}
          >
            Cancel
          </Button>
          <Button
            className="h-10 rounded-full bg-primary px-[18px] text-sm font-semibold text-white hover:bg-primary/90 disabled:opacity-100 disabled:[background:#0078d4] dark:[background:#28a8ea]"
            disabled={!dirty || save.isPending}
            onClick={() => save.mutate(draft)}
          >
            {save.isPending ? 'Saving…' : 'Save notifications'}
          </Button>
        </div>
      </footer>
    </div>
  )
}

function DigestOption({
  title,
  sub,
  count,
  ticks,
  active,
  onSelect,
}: {
  title: string
  sub: string
  count: number
  ticks: number
  active: boolean
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onSelect}
      className={`flex cursor-pointer flex-col gap-2.5 rounded-xl border p-3.5 text-left transition-colors ${
        active
          ? 'border-[1.5px] border-primary bg-[#f3f9fe] dark:bg-primary/10'
          : 'border-border bg-white hover:border-muted-foreground/40 dark:bg-card'
      }`}
    >
      <span className="flex w-full items-start justify-between gap-2">
        <span className="flex items-center gap-2">
          <span
            className={`flex size-[18px] shrink-0 items-center justify-center rounded-full border-2 ${active ? 'border-primary bg-primary' : 'border-muted-foreground/50'}`}
            aria-hidden="true"
          >
            {active && <span className="size-2 rounded-full bg-white" />}
          </span>
          <span>
            <span className="block text-[13px] font-bold">{title}</span>
            <span className="block text-[11.5px] text-muted-foreground">{sub}</span>
          </span>
        </span>
        <span className="text-right">
          <span
            className={`font-nunito text-lg leading-none font-extrabold ${active ? 'text-primary' : ''}`}
          >
            {count}
          </span>
          <span className="block text-[10px] text-muted-foreground">emails</span>
        </span>
      </span>
      <span className="flex h-[14px] items-end gap-[3px] overflow-hidden" aria-hidden="true">
        {Array.from({ length: ticks }, (_, i) => (
          <span
            key={i}
            className={`w-[2px] rounded-full ${active ? 'bg-primary' : 'bg-[#94a3b8]/60'}`}
            style={{ height: `${6 + ((i * 7) % 9)}px` }}
          />
        ))}
      </span>
    </button>
  )
}
