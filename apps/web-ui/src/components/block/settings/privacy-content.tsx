import { Button } from '@cloudrive/shared/ui'
import { useMutation } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'

import type { Models } from '@/lib/api/models'

import { useSession, SESSION_QUERY_KEY } from '@/hooks/use-session'
import { services } from '@/lib/api/services'
import { setStoredUser } from '@/lib/auth/token-storage'
import { getQueryClient } from '@/lib/providers/query-client'

import { DataInventory } from './privacy-held'
import { LogAndDelete } from './privacy-log'
import { resolvePrivacyPrefs, samePrivacyPrefs, type PrivacyKey } from './privacy-parts'
import { VisibilityCard } from './privacy-visibility'

/**
 * Settings — Privacy (Redesign): four visibility toggles (left) with the
 * "See as" stage they drive (right), the data inventory (held vs
 * never-held providers), then recent activity + delete-account specimen.
 * Draft toggles persist as privacy_prefs via PATCH /v1/me (Save/Cancel in
 * the footer). Export/activity/delete have no API service yet, so those
 * panels stay the design specimen with honest toasts.
 */
export default function PrivacyContent() {
  const { data: session, isLoading } = useSession()
  const user = session?.user

  const saved = useMemo(() => resolvePrivacyPrefs(user?.privacy_prefs), [user])
  const [draft, setDraft] = useState<Models.PrivacyPrefs>(saved)
  const [seededFor, setSeededFor] = useState(JSON.stringify(saved))
  const savedKey = JSON.stringify(saved)
  if (savedKey !== seededFor) {
    setSeededFor(savedKey)
    setDraft((prev) => (samePrivacyPrefs(prev, saved) ? saved : prev))
  }
  const dirty = !samePrivacyPrefs(draft, saved)

  const save = useMutation({
    mutationFn: async (prefs: Models.PrivacyPrefs) => {
      const res = await services.user.updateMe({
        first_name: user?.first_name ?? '',
        last_name: user?.last_name ?? '',
        job_title: user?.job_title ?? '',
        bio: user?.bio ?? '',
        phone: user?.phone ?? '',
        privacy_prefs: prefs,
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
      toast.success('Privacy settings saved')
    },
    onError: () => toast.error('Could not save privacy settings. Try again.'),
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
          Could not load your privacy settings.
        </div>
      </div>
    )
  }

  const seekerName =
    [user.first_name, user.last_name].filter(Boolean).join(' ').trim() || 'Linda Bertrand'

  return (
    <div className="flex w-full max-w-[1240px] flex-col gap-5 pt-6 pb-8">
      <header className="flex flex-col gap-1">
        <p className="text-xs text-muted-foreground">
          Settings&nbsp;&nbsp;/&nbsp;&nbsp;Account&nbsp;&nbsp;/&nbsp;&nbsp;Privacy
        </p>
        <h2 className="font-nunito text-[26px] leading-[1.15] font-extrabold tracking-tight text-foreground">
          Privacy
        </h2>
        <p className="text-[13.5px] leading-relaxed text-muted-foreground">
          See yourself the way others do, and exactly what Cloudrive keeps about you.
        </p>
      </header>

      <VisibilityCard
        draft={draft}
        seekerName={seekerName}
        onToggle={(key: PrivacyKey, value) => setDraft((d) => ({ ...d, [key]: value }))}
      />

      <DataInventory />

      <LogAndDelete />

      <footer className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 text-[12.5px] leading-relaxed text-muted-foreground">
          Visibility changes apply right away for new views. Workspace admins still see your name in
          the audit log.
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
            {save.isPending ? 'Saving…' : 'Save privacy'}
          </Button>
        </div>
      </footer>
    </div>
  )
}
