import { Button, Switch } from '@cloudrive/shared/ui'
import { useMutation } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'

import type { Models } from '@/lib/api/models'

import PageHeader from '@/components/layout/page-header'
import { useSession, SESSION_QUERY_KEY } from '@/hooks/use-session'
import { services } from '@/lib/api/services'
import { setStoredUser } from '@/lib/auth/token-storage'
import { getQueryClient } from '@/lib/providers/query-client'

import { resolvePrefs, samePrefs } from './notifications-parts'

const options = [
  ['file_shared', 'Files shared with me'],
  ['link_opened', 'Shared links opened'],
  ['storage_alert', 'Storage alerts'],
  ['weekly_digest', 'Weekly summary'],
  ['product_news', 'Product news'],
] as const

export default function NotificationsContent() {
  const { data: session, isLoading } = useSession()
  const user = session?.user
  const saved = useMemo(() => resolvePrefs(user?.notification_prefs), [user])
  const [draft, setDraft] = useState<Models.NotificationPrefs>(saved)
  const [seededFor, setSeededFor] = useState(JSON.stringify(saved))
  const savedKey = JSON.stringify(saved)
  if (savedKey !== seededFor) {
    setSeededFor(savedKey)
    setDraft((prev) => (samePrefs(prev, saved) ? saved : prev))
  }

  const dirty = !samePrefs(draft, saved)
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

  if (isLoading && !user) {
    return (
      <div className="flex min-w-0 w-full max-w-[1240px] wrap-anywhere flex-col gap-5 pb-8">
        <div className="rounded-2xl border border-border bg-card px-3 sm:px-6 py-16 text-center">
          <span className="inline-block size-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        </div>
      </div>
    )
  }

  if (!user) {
    return (
      <div className="flex min-w-0 w-full max-w-[1240px] wrap-anywhere flex-col gap-5 pb-8">
        <div className="rounded-2xl border border-border bg-card px-3 sm:px-6 py-16 text-center text-sm text-muted-foreground">
          Could not load your notification preferences.
        </div>
      </div>
    )
  }

  return (
    <div className="flex min-w-0 w-full max-w-[1240px] wrap-anywhere flex-col gap-5 pb-8">
      <PageHeader
        title="Notifications"
        breadcrumb={<>Settings / Account / Notifications</>}
        description={
          <>
            Cloudrive saves your preferences. Notification emails and digests are not available yet.
          </>
        }
      />
      <section className="flex max-w-2xl wrap-anywhere flex-col divide-y rounded-2xl border bg-card px-3 sm:px-6">
        {options.map(([key, label]) => (
          <label
            key={key}
            className="flex items-center justify-between gap-4 py-4 text-sm font-medium"
          >
            {label}
            <Switch
              aria-label={label}
              checked={draft[key]}
              onCheckedChange={(value) => setDraft((d) => ({ ...d, [key]: value }))}
            />
          </label>
        ))}
        <fieldset className="flex flex-wrap gap-5 py-3">
          <legend className="font-bold">Email frequency</legend>
          {(['immediately', 'daily', 'weekly'] as const).map((digest) => (
            <label key={digest} className="flex items-center gap-2 capitalize">
              <input
                type="radio"
                name="digest"
                checked={draft.digest === digest}
                onChange={() => setDraft((d) => ({ ...d, digest }))}
              />
              {digest}
            </label>
          ))}
        </fieldset>
      </section>
      <footer className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 text-sm leading-relaxed text-muted-foreground">
          Saving these preferences does not start email delivery.
        </p>
        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant="outline"
            className="h-auto min-h-10 max-w-full whitespace-normal rounded-full px-[18px] text-sm font-semibold"
            disabled={!dirty || save.isPending}
            onClick={() => setDraft(saved)}
          >
            Cancel
          </Button>
          <Button
            className="h-auto min-h-10 max-w-full whitespace-normal rounded-full bg-primary px-[18px] text-sm font-semibold text-primary-foreground disabled:opacity-100"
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
