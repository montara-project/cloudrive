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

import { JourneyCard } from './general-journey'
import { resolveGeneralPrefs, sameGeneralPrefs } from './general-parts'
import { ReadsCard } from './general-reads'

/**
 * Settings — General (Redesign): one file's journey — how it reads in a list,
 * then what happens to an upload — every stop is one setting. Draft state
 * drives the specimen live (language word, date, time in the chosen zone);
 * Save persists general_prefs via PATCH /v1/me.
 */
export default function GeneralContent() {
  const { data: session, isLoading } = useSession()
  const user = session?.user
  const { workspace, workspaces } = useWorkspaceContext()

  const saved = useMemo(() => resolveGeneralPrefs(user?.general_prefs), [user])
  const [draft, setDraft] = useState<Models.GeneralPrefs>(saved)
  const [seededFor, setSeededFor] = useState(JSON.stringify(saved))
  const savedKey = JSON.stringify(saved)
  if (savedKey !== seededFor) {
    setSeededFor(savedKey)
    setDraft((prev) => (sameGeneralPrefs(prev, saved) ? saved : prev))
  }
  const dirty = !sameGeneralPrefs(draft, saved)

  const save = useMutation({
    mutationFn: async (prefs: Models.GeneralPrefs) => {
      const res = await services.user.updateMe({
        first_name: user?.first_name ?? '',
        last_name: user?.last_name ?? '',
        job_title: user?.job_title ?? '',
        bio: user?.bio ?? '',
        phone: user?.phone ?? '',
        general_prefs: prefs,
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
      toast.success('General settings saved')
    },
    onError: () => toast.error('Could not save general settings. Try again.'),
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
          Could not load your general settings.
        </div>
      </div>
    )
  }

  return (
    <div className="flex w-full max-w-[1240px] flex-col gap-5 pt-6 pb-8">
      <header className="flex flex-col gap-1.5">
        <p className="text-xs text-muted-foreground">
          Settings&nbsp;&nbsp;/&nbsp;&nbsp;General&nbsp;&nbsp;/&nbsp;&nbsp;General
        </p>
        <h2 className="font-nunito text-[26px] leading-[1.15] font-extrabold tracking-tight text-foreground">
          General
        </h2>
        <p className="text-[13.5px] leading-relaxed text-muted-foreground">
          Language, defaults and everyday upload behaviour, shown on one file from the moment it
          reads in a list to the moment it&apos;s deleted.
        </p>
      </header>

      <ReadsCard draft={draft} onChange={setDraft} />
      <JourneyCard
        draft={draft}
        onChange={setDraft}
        workspaces={workspaces}
        workspace={workspace}
      />

      <footer className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 text-[12.5px] leading-relaxed text-muted-foreground">
          Language, time zone and date format follow your account to every device. Upload settings
          apply to this account only.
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
            {save.isPending ? 'Saving…' : 'Save general'}
          </Button>
        </div>
      </footer>
    </div>
  )
}
