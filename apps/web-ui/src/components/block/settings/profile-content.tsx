import { LoadingRows, BusyLabel, Button, Input } from '@cloudrive/shared/ui'
import { useMutation } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'

import PageHeader from '@/components/layout/page-header'
import { useSession } from '@/hooks/use-session'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'

import {
  ProfileField,
  FIELD_META,
  InlineInput,
  changeTitle,
  changedFields,
  initialsOf,
  sameDraft,
  type ProfileDraft,
} from './profile-parts'

export default function ProfileContent() {
  const { data: session, isLoading } = useSession()
  const { organization, workspace } = useWorkspaceContext()
  const user = session?.user

  const saved = useMemo<ProfileDraft>(
    () => ({
      first_name: user?.first_name ?? '',
      last_name: user?.last_name ?? '',
      job_title: user?.job_title ?? '',
      bio: user?.bio ?? '',
      phone: user?.phone ?? '',
    }),
    [user]
  )
  const [draft, setDraft] = useState<ProfileDraft>(saved)
  const [seededFor, setSeededFor] = useState<string>(JSON.stringify(saved))

  // A fresh saved profile (initial load, background poll, or our own save)
  // re-seeds the draft — unless the user has unsaved edits, which win.
  const savedKey = JSON.stringify(saved)
  if (savedKey !== seededFor) {
    setSeededFor(savedKey)
    setDraft((prev) => (sameDraft(prev, saved) ? saved : prev))
  }

  const dirty = !sameDraft(draft, saved)
  const changed: Array<keyof ProfileDraft> = dirty ? changedFields(draft, saved) : []
  const firstChange = changed[0]

  const fullName =
    [draft.first_name, draft.last_name].filter(Boolean).join(' ').trim() ||
    user?.email ||
    'Your name'
  const initials = initialsOf(fullName, user?.email ?? '')
  const orgLabel = (organization?.name ?? 'Organization').toUpperCase()
  const wsLabel = (workspace?.name ?? workspace?.slug ?? 'Workspace').toUpperCase()
  const since = user?.created_at
    ? `SINCE ${new Date(user.created_at).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }).toUpperCase()}`
    : ''

  const save = useMutation({
    ...queries.user.updateMe(),
    onSuccess: () => toast.success('Profile saved'),
    onError: () => toast.error('Could not save your profile. Try again.'),
  })

  const handleSave = () => {
    if (!dirty || save.isPending) return
    save.mutate({
      first_name: draft.first_name.trim(),
      last_name: draft.last_name.trim(),
      job_title: draft.job_title.trim(),
      bio: draft.bio.trim(),
      phone: draft.phone.trim(),
    })
  }

  const handleCancel = () => setDraft(saved)

  return (
    <div className="flex min-w-0 w-full max-w-[1240px] wrap-anywhere flex-col gap-4 pb-8">
      <PageHeader
        title="Profile"
        breadcrumb={<>Settings / Account / Profile</>}
        description={
          <>Edit your name, job title, bio and phone. Your sign-in email is read-only.</>
        }
      />

      {isLoading && !user ? (
        <div className="rounded-xl border border-border bg-card px-3 sm:px-4 py-16 text-center">
          <LoadingRows label="Loading settings…" count={3} />
        </div>
      ) : !user ? (
        <div className="rounded-xl border border-border bg-card px-3 sm:px-4 py-16 text-center text-sm text-muted-foreground">
          Could not load your profile.
        </div>
      ) : (
        <>
          <section className="@container rounded-lg border bg-background">
            <div className="flex items-center gap-3 border-b bg-muted/40 px-4 py-3">
              <span
                className="grid size-10 shrink-0 place-items-center rounded-full bg-primary text-sm font-semibold text-primary-foreground"
                aria-hidden
              >
                {user.image ? (
                  <img src={user.image} alt="" className="size-full rounded-full object-cover" />
                ) : (
                  initials
                )}
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium">
                  {orgLabel} · {wsLabel}
                </p>
                <p className="text-xs text-muted-foreground">{since}</p>
              </div>
            </div>
            <div className="divide-y px-4">
              <ProfileField meta={FIELD_META.name}>
                <div className="flex items-end gap-2">
                  <Input
                    aria-label="Full name"
                    value={`${draft.first_name}${draft.last_name ? ` ${draft.last_name}` : ''}`}
                    onChange={(event) => {
                      const parts = event.target.value.split(' ')
                      setDraft((prev) => ({
                        ...prev,
                        first_name: parts[0] ?? '',
                        last_name: parts.slice(1).join(' '),
                      }))
                    }}
                    className="h-auto min-w-0 flex-1 border-0 bg-transparent p-0 text-base md:text-sm font-medium shadow-none outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring dark:bg-transparent"
                    placeholder="Your name"
                  />
                </div>
              </ProfileField>

              <ProfileField
                meta={FIELD_META.job}
                tag={dirty && draft.job_title !== saved.job_title ? 'editing' : undefined}
              >
                <InlineInput
                  ariaLabel="Job title"
                  value={draft.job_title}
                  onChange={(value) => setDraft((prev) => ({ ...prev, job_title: value }))}
                  className="text-base md:text-sm font-semibold"
                  placeholder="Add a job title"
                />
              </ProfileField>

              <ProfileField meta={FIELD_META.bio}>
                <InlineInput
                  ariaLabel="Bio"
                  value={draft.bio}
                  onChange={(value) => setDraft((prev) => ({ ...prev, bio: value }))}
                  className="text-base md:text-sm font-medium"
                  placeholder="A line about you"
                />
              </ProfileField>

              <ProfileField meta={FIELD_META.email}>
                <p className="wrap-anywhere text-sm font-semibold text-foreground">{user.email}</p>
              </ProfileField>

              <ProfileField
                meta={FIELD_META.phone}
                tag={!draft.phone.trim() ? 'optional' : undefined}
              >
                <InlineInput
                  ariaLabel="Phone number"
                  value={draft.phone}
                  onChange={(value) => setDraft((prev) => ({ ...prev, phone: value }))}
                  className="text-base md:text-sm font-semibold"
                  placeholder="+62 800 0000 0000"
                  inputMode="tel"
                />
              </ProfileField>
            </div>
          </section>

          <footer className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/40 px-4 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span
                className={`flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-extrabold ${dirty ? 'bg-success text-success-foreground' : 'bg-muted text-muted-foreground'}`}
                aria-hidden="true"
              >
                {dirty ? changed.length : '0'}
              </span>
              <div className="min-w-0">
                <p className="wrap-anywhere text-sm font-bold">
                  {dirty && firstChange ? changeTitle(firstChange, draft) : 'No changes yet'}
                </p>
                <p className="wrap-anywhere text-xs text-muted-foreground">
                  {dirty
                    ? 'Save to update your profile.'
                    : 'Edit a field above to update your profile.'}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                variant="outline"
                className="h-auto min-h-10 max-w-full whitespace-normal rounded-lg px-[18px] text-sm font-semibold"
                disabled={!dirty || save.isPending}
                onClick={handleCancel}
              >
                Cancel
              </Button>
              <Button
                className="h-auto min-h-10 max-w-full whitespace-normal rounded-lg bg-primary px-[18px] text-sm font-semibold text-primary-foreground disabled:opacity-100"
                disabled={!dirty || save.isPending}
                onClick={handleSave}
              >
                {save.isPending ? <BusyLabel>Saving…</BusyLabel> : 'Save changes'}
              </Button>
            </div>
          </footer>
        </>
      )}
    </div>
  )
}
