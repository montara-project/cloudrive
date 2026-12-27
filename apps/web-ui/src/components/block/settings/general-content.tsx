import { Button } from '@cloudrive/shared/ui'
import { useMutation } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'

import type { Models } from '@/lib/api/models'

import PageHeader from '@/components/layout/page-header'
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
          Could not load your general settings.
        </div>
      </div>
    )
  }

  return (
    <div className="flex min-w-0 w-full max-w-[1240px] wrap-anywhere flex-col gap-5 pb-8">
      <PageHeader
        title="General"
        breadcrumb={<>Settings / General / General</>}
        description={
          <>
            Preview only. Cloudrive saves these preferences but does not apply them to the app or
            your files. The file, dates and actions below are examples.
          </>
        }
      />

      <ReadsCard draft={draft} onChange={setDraft} />
      <JourneyCard
        draft={draft}
        onChange={setDraft}
        workspaces={workspaces}
        workspace={workspace}
      />

      <footer className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 text-sm leading-relaxed text-muted-foreground">
          Saving updates your preferences only.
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
            {save.isPending ? 'Saving…' : 'Save general'}
          </Button>
        </div>
      </footer>
    </div>
  )
}
