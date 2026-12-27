import { Button, Switch } from '@cloudrive/shared/ui'
import { useMutation } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'

import type { Models } from '@/lib/api/models'

import { PublicLinkList } from '@/components/block/drive/public-links'
import PageHeader from '@/components/layout/page-header'
import { useSession, SESSION_QUERY_KEY } from '@/hooks/use-session'
import { services } from '@/lib/api/services'
import { setStoredUser } from '@/lib/auth/token-storage'
import { getQueryClient } from '@/lib/providers/query-client'

import { resolveSharingPrefs, sameSharingPrefs, VALID_OPTIONS, validLabel } from './sharing-parts'

const options = [
  ['anyone_with_link', 'Allow anyone with the link'],
  ['allow_downloads', 'Allow downloads'],
  ['require_password', 'Require a password'],
  ['show_file_names', 'Show file names'],
  ['members_only', 'Members only'],
  ['editors_reshare', 'Allow editors to share again'],
  ['notify_shares', 'Notify me of new shares'],
] as const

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
          Could not load your sharing settings.
        </div>
      </div>
    )
  }

  return (
    <div className="flex min-w-0 w-full max-w-[1240px] wrap-anywhere flex-col gap-5 pb-8">
      <PageHeader
        title="Sharing &amp; Links"
        breadcrumb={<>Settings / Sharing &amp; Other / Sharing &amp; Links</>}
        description={<>Owners and admins can share Google Drive files for 1, 7 or 30 days.</>}
      />
      <PublicLinkList />
      <h2 className="font-semibold">Saved preferences (for future use only)</h2>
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
          <legend className="font-bold">Link expiration</legend>
          {VALID_OPTIONS.map(({ days }) => (
            <label key={days} className="flex items-center gap-2">
              <input
                type="radio"
                name="expiry"
                checked={draft.valid_days === days}
                onChange={() => setDraft((d) => ({ ...d, valid_days: days }))}
              />
              {validLabel(days)}
            </label>
          ))}
        </fieldset>
      </section>
      <footer className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 text-sm leading-relaxed text-muted-foreground">
          Saving these choices does not grant or restrict access to files.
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
            className="h-auto min-h-10 max-w-full whitespace-normal rounded-full px-[18px] text-sm font-semibold"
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
