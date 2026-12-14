import { Button, Input } from '@cloudrive/shared/ui'
import { IconCamera } from '@tabler/icons-react'
import { useMutation } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'

import { useSession } from '@/hooks/use-session'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'

import {
  BadgeField,
  FIELD_META,
  InlineInput,
  MiniAvatar,
  Satellite,
  changeTitle,
  changedFields,
  initialsOf,
  maskPhone,
  sameDraft,
  type ProfileDraft,
} from './profile-parts'

/**
 * Settings — Profile (Redesign): the ID-badge board. The badge is the form —
 * fields edit in place on the card, coloured connector lines run to satellite
 * cards showing where each line appears. Only name/job/bio/phone are editable
 * (email is the sign-in identity, fixed here and confirmed via a link in the
 * real product). Save persists via PATCH /v1/me; Cancel reverts to the saved
 * profile.
 */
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
  const orgLabel = (organization?.name ?? 'Montara').toUpperCase()
  const wsLabel = (workspace?.name ?? workspace?.slug ?? 'WS 1').toUpperCase()
  const since = user?.created_at
    ? `SINCE ${new Date(user.created_at).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }).toUpperCase()}`
    : 'SINCE MAR 2026'
  const maskedPhone = draft.phone ? maskPhone(draft.phone) : ''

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
    <div className="flex w-full max-w-[1240px] flex-col gap-5 pt-6 pb-8">
      <header className="flex flex-col gap-1.5">
        <p className="text-xs text-muted-foreground">
          Settings&nbsp;&nbsp;/&nbsp;&nbsp;Account&nbsp;&nbsp;/&nbsp;&nbsp;Profile
        </p>
        <h2 className="font-nunito text-[26px] leading-[1.15] font-extrabold tracking-tight text-foreground">
          Profile
        </h2>
        <p className="text-[13.5px] leading-relaxed text-muted-foreground">
          Your name, photo and contact details as shown across Cloudrive. Edit the badge; the lines
          show where each line of it appears.
        </p>
      </header>

      {isLoading && !user ? (
        <div className="rounded-2xl border border-border bg-card px-6 py-16 text-center">
          <span className="inline-block size-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        </div>
      ) : !user ? (
        <div className="rounded-2xl border border-border bg-card px-6 py-16 text-center text-sm text-muted-foreground">
          Could not load your profile.
        </div>
      ) : (
        <>
          <section className="bg-fine-grid-board overflow-hidden rounded-2xl border border-border p-4 sm:p-6">
            <div className="@container relative mx-auto flex w-full max-w-[1192px] flex-col @min-[1080px]:block">
              <svg
                className="pointer-events-none absolute inset-0 hidden h-full w-full @min-[1080px]:block"
                viewBox="0 0 1192 600"
                fill="none"
                aria-hidden="true"
                preserveAspectRatio="none"
              >
                <path d="M406 243c-35 0-35-193-70-193" stroke="#7f22fe" strokeWidth="1.8" />
                <path d="M406 304c-35 0-35-74-70-74" stroke="#0f8a55" strokeWidth="1.8" />
                <path
                  d="M406 359c-35 0-35 41-70 41"
                  stroke="#f0a90e"
                  strokeWidth="1.8"
                  strokeDasharray="5 4"
                />
                <path d="M786 413.5c35 0 35-253.5 70-253.5" stroke="#0078d4" strokeWidth="1.8" />
                <path d="M786 469c35 0 35-99 70-99" stroke="#c02626" strokeWidth="1.8" />
              </svg>

              {/* Left satellites — Pen positions x=0 y=10/190/350 */}
              <div className="z-10 mt-6 flex w-full flex-col gap-6 @min-[1080px]:absolute @min-[1080px]:top-[1.67%] @min-[1080px]:left-0 @min-[1080px]:mt-0 @min-[1080px]:h-full @min-[1080px]:w-[27.68%] @min-[1080px]:gap-0">
                <div className="w-full @min-[1080px]:absolute @min-[1080px]:top-0 @min-[1080px]:left-0 @min-[1080px]:w-full">
                  <Satellite
                    color="#7f22fe"
                    label="NAME + PHOTO"
                    where="Jamal's inbox"
                    note="Shown to people you share files with."
                  >
                    <div className="flex items-center gap-2.5">
                      <MiniAvatar initials={initials} color="#7f22fe" />
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 text-[12.5px] leading-snug font-semibold">
                          {fullName} shared Q4-board-deck.pdf with you
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          Can edit · {wsLabel} · just now
                        </p>
                      </div>
                    </div>
                  </Satellite>
                </div>

                <div className="w-full @min-[1080px]:absolute @min-[1080px]:top-[31.67%] @min-[1080px]:left-0 @min-[1080px]:w-full">
                  <Satellite
                    color="#0f8a55"
                    label="JOB TITLE"
                    where="Organizations"
                    note="Your role in your organization, beside your seat."
                  >
                    <div className="flex items-center gap-2.5">
                      <MiniAvatar initials={initials} color="#0f8a55" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12.5px] leading-snug font-bold">{fullName}</p>
                        <p className="truncate text-[11.5px] text-[#0f8a55]">
                          {draft.job_title.trim() || 'Add a job title'}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-full bg-muted px-[7px] py-px font-geist-mono text-[9.5px] font-bold tracking-wide text-muted-foreground">
                        OWNER
                      </span>
                    </div>
                  </Satellite>
                </div>

                <div className="w-full @min-[1080px]:absolute @min-[1080px]:top-[58.33%] @min-[1080px]:left-0 @min-[1080px]:w-full">
                  <Satellite
                    color="#f0a90e"
                    label="BIO"
                    where="cloudrive.app/s/k7Qm2x"
                    note="Hidden because “Show my name on public links” is off."
                    footer={
                      <span className="cursor-pointer text-[11.5px] font-bold text-primary hover:underline">
                        Change in Privacy
                      </span>
                    }
                  >
                    <div className="relative overflow-hidden rounded-lg">
                      <div className="flex items-center gap-2.5 opacity-45 blur-[3px]">
                        <MiniAvatar initials={initials} color="#f0a90e" />
                        <div className="min-w-0">
                          <p className="truncate text-[12.5px] font-bold">{fullName}</p>
                          <p className="line-clamp-2 text-[11.5px] text-muted-foreground">
                            {draft.bio.trim() || 'Your bio appears here.'}
                          </p>
                        </div>
                      </div>
                      <span className="absolute inset-0 flex items-center justify-center">
                        <span className="mx-2 inline-flex items-center gap-1.5 rounded-full bg-zinc-950 px-2.5 py-1 text-center text-[11px] font-bold text-white dark:bg-zinc-200 dark:text-zinc-950">
                          Visitors see “Shared via Cloudrive”
                        </span>
                      </span>
                    </div>
                  </Satellite>
                </div>
              </div>

              {/* ID badge — the editable form */}
              <div className="z-10 order-first mx-auto w-full max-w-[380px] @min-[1080px]:order-none @min-[1080px]:mt-[10px] @min-[1080px]:w-[31.88%] @min-[1080px]:max-w-none">
                <div className="w-full overflow-hidden rounded-[20px] border border-[#d6dee8] bg-white shadow-[0_14px_32px_rgba(15,23,43,0.15)] dark:border-border dark:bg-card">
                  <div className="bg-fine-grid-blue relative flex h-24 justify-center">
                    <span
                      className="mt-3.5 h-2.5 w-16 rounded-full bg-[#005a9e]"
                      aria-hidden="true"
                    />
                    <span
                      className="absolute -bottom-[52px] flex size-[104px] items-center justify-center rounded-full border-[5px] border-white bg-primary font-nunito text-4xl font-extrabold text-white shadow-[0_4px_10px_rgba(15,23,43,0.2)]"
                      aria-hidden="true"
                    >
                      {user.image ? (
                        <img
                          src={user.image}
                          alt=""
                          className="size-full rounded-full object-cover"
                        />
                      ) : (
                        initials
                      )}
                    </span>
                  </div>

                  <div className="flex flex-col px-6 pt-[60px] pb-[22px]">
                    <button
                      type="button"
                      className="mb-3.5 inline-flex h-[30px] w-fit items-center gap-1.5 self-center rounded-full border border-border bg-white px-3 text-xs font-semibold text-foreground shadow-xs transition-colors hover:bg-muted dark:bg-card"
                      onClick={() => toast.info('Photo upload is not available yet.')}
                    >
                      <IconCamera className="size-[13px]" />
                      Change photo
                    </button>

                    <BadgeField meta={FIELD_META.name}>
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
                          className="h-auto min-w-0 flex-1 border-0 bg-transparent p-0 font-nunito text-[22px] leading-tight font-extrabold tracking-tight shadow-none outline-none placeholder:text-muted-foreground/60 focus-visible:ring-0 dark:bg-transparent"
                          placeholder="Your name"
                        />
                      </div>
                    </BadgeField>

                    <BadgeField
                      meta={FIELD_META.job}
                      tag={dirty && draft.job_title !== saved.job_title ? 'editing' : undefined}
                    >
                      <InlineInput
                        ariaLabel="Job title"
                        value={draft.job_title}
                        onChange={(value) => setDraft((prev) => ({ ...prev, job_title: value }))}
                        className="text-sm font-semibold"
                        placeholder="Add a job title"
                      />
                    </BadgeField>

                    <BadgeField meta={FIELD_META.bio} input={draft.bio.trim().length > 60}>
                      <InlineInput
                        ariaLabel="Bio"
                        value={draft.bio}
                        onChange={(value) => setDraft((prev) => ({ ...prev, bio: value }))}
                        className="text-[13px] font-medium"
                        placeholder="A line about you"
                      />
                    </BadgeField>

                    <BadgeField meta={FIELD_META.email}>
                      <p className="truncate text-sm font-semibold text-foreground">{user.email}</p>
                    </BadgeField>

                    <BadgeField
                      meta={FIELD_META.phone}
                      tag={!draft.phone.trim() ? 'optional' : undefined}
                    >
                      <InlineInput
                        ariaLabel="Phone number"
                        value={draft.phone}
                        onChange={(value) => setDraft((prev) => ({ ...prev, phone: value }))}
                        className="text-sm font-semibold"
                        placeholder="+62 800 0000 0000"
                        inputMode="tel"
                      />
                    </BadgeField>

                    <div className="mt-3 flex items-center justify-between border-t border-border/70 pt-3">
                      <span className="font-geist-mono text-[10.5px] font-bold tracking-wide text-[#0060ab] dark:text-primary">
                        {orgLabel} · OWNER · {wsLabel}
                      </span>
                      <span className="font-geist-mono text-[10.5px] tracking-wide text-muted-foreground">
                        {since}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Right satellites */}
              <div className="z-10 mt-6 flex w-full flex-col gap-6 @min-[1080px]:absolute @min-[1080px]:top-[20%] @min-[1080px]:right-0 @min-[1080px]:mt-0 @min-[1080px]:h-full @min-[1080px]:w-[27.68%] @min-[1080px]:gap-0">
                <div className="w-full @min-[1080px]:absolute @min-[1080px]:top-0 @min-[1080px]:right-0 @min-[1080px]:w-full">
                  <Satellite
                    color="#0078d4"
                    label="EMAIL"
                    where="Sign-in & notices"
                    note="Changing it sends a confirmation link to the new address first."
                  >
                    <div className="flex flex-col gap-0.5">
                      <p className="font-geist-mono text-[10.5px] text-muted-foreground">
                        To: {user.email}
                      </p>
                      <p className="text-[12.5px] font-bold">Your sign-in link for Cloudrive</p>
                      <p className="text-[11.5px] text-muted-foreground">
                        Also gets the weekly digest and storage alerts.
                      </p>
                    </div>
                  </Satellite>
                </div>

                <div className="w-full @min-[1080px]:absolute @min-[1080px]:top-[35%] @min-[1080px]:right-0 @min-[1080px]:w-full">
                  <Satellite
                    color="#c02626"
                    label="PHONE"
                    where="Security alerts only"
                    note="Optional. Never shown to other people."
                  >
                    <div className="flex flex-col gap-2">
                      <p className="font-geist-mono text-[10.5px] text-muted-foreground">
                        Cloudrive · SMS to {maskedPhone || '••••'}
                      </p>
                      <p className="rounded-xl rounded-bl-sm bg-muted px-3 py-2 text-xs leading-relaxed">
                        New sign-in to Cloudrive from iPhone, Jakarta, 9 Dec 21:04. Not you? Change
                        your password.
                      </p>
                    </div>
                  </Satellite>
                </div>
              </div>
            </div>
          </section>

          <footer className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-border bg-card px-[18px] py-[14px] shadow-xs">
            <div className="flex min-w-0 items-center gap-2.5">
              <span
                className={`flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-extrabold text-white ${dirty ? 'bg-[#0f8a55]' : 'bg-muted-foreground/40'}`}
                aria-hidden="true"
              >
                {dirty ? changed.length : '0'}
              </span>
              <div className="min-w-0">
                <p className="truncate text-[13px] font-bold">
                  {dirty && firstChange ? changeTitle(firstChange, draft) : 'No changes yet'}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {dirty
                    ? 'Appears beside your seat in Organizations once you save.'
                    : 'Edit the badge above — changes collect here before they save.'}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2.5">
              <Button
                variant="outline"
                className="h-10 rounded-lg px-[18px] text-sm font-semibold"
                disabled={!dirty || save.isPending}
                onClick={handleCancel}
              >
                Cancel
              </Button>
              <Button
                className="h-10 rounded-lg bg-primary px-[18px] text-sm font-semibold text-white hover:bg-primary/90 disabled:opacity-100 disabled:[background:#0078d4] dark:[background:#28a8ea]"
                disabled={!dirty || save.isPending}
                onClick={handleSave}
              >
                {save.isPending ? 'Saving…' : 'Save changes'}
              </Button>
            </div>
          </footer>
        </>
      )}
    </div>
  )
}
