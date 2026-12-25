import { Button } from '@cloudrive/shared/ui'
import { useMutation } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'

import type { Models } from '@/lib/api/models'

import { useSession, SESSION_QUERY_KEY } from '@/hooks/use-session'
import { services } from '@/lib/api/services'
import { setStoredUser } from '@/lib/auth/token-storage'
import { getQueryClient } from '@/lib/providers/query-client'

import { LiveLinksCard } from './sharing-live'
import { resolveSharingPrefs, sameSharingPrefs } from './sharing-parts'
import { SharePathCard } from './sharing-path'
import { VisitorPreview } from './sharing-preview'
import { SharingTicket } from './sharing-ticket'

/**
 * Settings — Sharing & Links (Redesign): the default public-link ticket
 * (left) with the visitor specimen it produces (right), then where a
 * person-share can travel and the live-links specimen. The four ticket
 * switches, the validity ruler and the path switches edit a draft that
 * Save persists as sharing_prefs via PATCH /v1/me; the visitor page and
 * diagram badges follow the draft live. No link/share service exists in
 * the API yet, so live links + diagram people stay the design specimen.
 */
export default function SharingContent() {
  const { data: session, isLoading } = useSession()
  const user = session?.user

  const saved = useMemo(() => resolveSharingPrefs(user?.sharing_prefs), [user])
  const [draft, setDraft] = useState<Models.SharingPrefs>(saved)
  const [seededFor, setSeededFor] = useState(JSON.stringify(saved))
  const savedKey = JSON.stringify(saved)
  if (savedKey !== seededFor) {
    setSeededFor(savedKey)
    setDraft((prev) => (sameSharingPrefs(prev, saved) ? saved : prev))
  }
  const dirty = !sameSharingPrefs(draft, saved)

  const save = useMutation({
    mutationFn: async (prefs: Models.SharingPrefs) => {
      const res = await services.user.updateMe({
        first_name: user?.first_name ?? '',
        last_name: user?.last_name ?? '',
        job_title: user?.job_title ?? '',
        bio: user?.bio ?? '',
        phone: user?.phone ?? '',
        sharing_prefs: prefs,
      })
      return res.data
    },
    onSuccess: (updated) => {
      const qc = getQueryClient()
      qc.setQueryData(SESSION_QUERY_KEY, (prev: unknown) => {
        const s = prev as { user?: unknown } | null | undefined
        return s?.user ? { ...s, user: updated } : prev
      })
      setStoredUser(updated)
      toast.success('Sharing settings saved')
    },
    onError: () => toast.error('Could not save sharing settings. Try again.'),
  })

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
          Could not load your sharing settings.
        </div>
      </div>
    )
  }

  return (
    <div className="flex w-full max-w-[1240px] flex-col gap-5 pt-6 pb-8">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <p className="text-xs text-muted-foreground">
            Settings&nbsp;&nbsp;/&nbsp;&nbsp;Sharing &amp; Other&nbsp;&nbsp;/&nbsp;&nbsp;Sharing
            &amp; Links
          </p>
          <h2 className="font-nunito text-[26px] leading-[1.15] font-extrabold tracking-tight text-foreground">
            Sharing &amp; Links
          </h2>
          <p className="text-[13.5px] leading-relaxed text-muted-foreground">
            Every new link starts as this ticket. Change it here, check what a visitor will see.
          </p>
        </div>
        <p className="flex shrink-0 items-center gap-2 rounded-full bg-[#e8f1fd] px-3 py-[7px] text-[12.5px] font-semibold text-primary">
          <span className="size-[7px] rounded-full bg-primary" aria-hidden="true" />4 live links ·
          61 visits this week
        </p>
      </header>

      <div className="flex flex-wrap items-start gap-5">
        <SharingTicket
          draft={draft}
          onToggle={(key, value) => setDraft((d) => ({ ...d, [key]: value }))}
          onValidDays={(days) => setDraft((d) => ({ ...d, valid_days: days }))}
        />
        <div className="min-w-[280px] flex-1">
          <VisitorPreview draft={draft} />
        </div>
      </div>

      <div className="flex flex-wrap items-start gap-5">
        <SharePathCard
          draft={draft}
          onToggle={(key, value) => setDraft((d) => ({ ...d, [key]: value }))}
        />
        <LiveLinksCard />
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 text-[12.5px] leading-relaxed text-muted-foreground">
          New defaults apply to links and shares you create from now on. Live links keep their own
          settings.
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
            className="h-10 rounded-full px-[18px] text-sm font-semibold"
            disabled={!dirty || save.isPending}
            onClick={() => save.mutate(draft)}
          >
            {save.isPending ? 'Saving…' : 'Save sharing'}
          </Button>
        </div>
      </footer>
    </div>
  )
}
