import { cn } from '@cloudrive/shared/lib'
import { Switch } from '@cloudrive/shared/ui'
import {
  IconEye,
  IconFileTypePdf,
  IconInfoCircle,
  IconLink,
  IconLock,
  IconSearch,
} from '@tabler/icons-react'
import { useState } from 'react'

import type { Models } from '@/lib/api/models'

import { Marker, TOGGLES, VIEWERS, type PrivacyKey, type ViewerKind } from './privacy-parts'

function Avatar({ initials, className }: { initials: string; className: string }) {
  return (
    <span
      className={cn(
        'flex size-[30px] shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white',
        className
      )}
      aria-hidden="true"
    >
      {initials}
    </span>
  )
}

const MEMBER_ROWS = [
  { initials: 'LB', name: 'Linda Bertrand (you)', role: 'Owner', cls: 'bg-[#0078d4]', you: true },
  { initials: 'JO', name: 'Jamal Ortiz', role: 'Admin', cls: 'bg-[#e17100]', you: false },
  { initials: 'SN', name: 'Sofia Nguyen', role: 'Member', cls: 'bg-[#7f22fe]', you: false },
]

/**
 * "See as" stage (Pen `Seen By Stage`): viewer tabs (Jamal member / outside
 * WS 1 / public visitor / support) over three vignettes bound to markers
 * 1-3. Viewer 4 (support) sees the name regardless — that is the admin-note
 * rule made visible; visitor sees only what toggle 4 allows. Vignettes
 * follow the draft toggles.
 */
function Stage({
  draft,
  viewer,
  onViewer,
  seekerName,
}: {
  draft: Models.PrivacyPrefs
  viewer: ViewerKind
  onViewer: (v: ViewerKind) => void
  seekerName: string
}) {
  const isSupport = viewer === 'support'
  const isVisitor = viewer === 'visitor'
  const profileVisible = isSupport || (draft.show_profile && viewer === 'member')
  const searchable = isSupport || draft.appear_in_search
  const presenceVisible = draft.share_activity
  const shortName = seekerName.split(' ')[0] || 'Linda'

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-4 rounded-r-2xl bg-muted/60 p-6">
      <div className="flex flex-wrap items-center gap-2.5">
        <p className="flex items-center gap-2 text-[13px] font-semibold text-muted-foreground">
          <IconEye className="size-4" aria-hidden="true" />
          See as
        </p>
        <div
          className="flex flex-wrap gap-0.5 rounded-lg bg-border/70 p-[3px]"
          role="tablist"
          aria-label="Viewer"
        >
          {VIEWERS.map((v) => (
            <button
              key={v.kind}
              type="button"
              role="tab"
              aria-selected={viewer === v.kind}
              onClick={() => onViewer(v.kind)}
              className={cn(
                'rounded-md px-2.5 py-1.5 text-[12.5px] whitespace-nowrap transition-colors',
                viewer === v.kind
                  ? 'bg-card font-bold text-foreground shadow-xs'
                  : 'font-medium text-muted-foreground hover:text-foreground'
              )}
            >
              {v.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <section aria-label="Members vignette" className="rounded-xl bg-card p-4 shadow-xs">
          <div className="flex items-center gap-2 pb-1.5">
            <Marker n="1" active={profileVisible} />
            <h4 className="text-[13px] font-bold text-foreground">WS 1 · Members (18)</h4>
          </div>
          {profileVisible ? (
            MEMBER_ROWS.map((r) => (
              <div
                key={r.initials}
                className={cn(
                  'flex items-center gap-2.5 rounded-lg px-2 py-1.5',
                  r.you && viewer === 'member' ? 'bg-[#e8f1fd]' : undefined
                )}
              >
                <Avatar initials={r.initials} className={r.cls} />
                <span className="min-w-0 flex-1 truncate text-[13px] font-bold text-foreground">
                  {r.name}
                </span>
                <span className="text-[12px] text-muted-foreground">{r.role}</span>
              </div>
            ))
          ) : (
            <p className="flex items-center gap-1.5 px-2 py-3 text-[12.5px] text-muted-foreground">
              <IconLock className="size-[13px] shrink-0" aria-hidden="true" />
              Hidden from {isVisitor ? 'public visitors' : 'this viewer'} — profile is off.
            </p>
          )}
          {isVisitor ? (
            <p className="flex items-center gap-1.5 px-2 pt-2 text-[12px] text-muted-foreground">
              <IconLink className="size-[13px] shrink-0" aria-hidden="true" />
              {draft.name_on_links
                ? `Visitors see "Shared by ${shortName} B." on your links.`
                : 'Visitors see "Shared via Cloudrive" — no name.'}
            </p>
          ) : null}
        </section>

        <section aria-label="Search vignette" className="rounded-xl bg-card p-4 shadow-xs">
          <div className="flex items-center gap-2">
            <Marker n="2" active={searchable} />
            <h4 className="text-[13px] font-bold text-foreground">Jamal searches people</h4>
          </div>
          <div className="mt-2 flex h-9 items-center gap-2 rounded-lg border border-border px-2.5 text-[13px] text-foreground">
            <IconSearch className="size-[14px] text-muted-foreground" aria-hidden="true" />
            linda@
          </div>
          {searchable && !isVisitor ? (
            <>
              <div className="mt-2 flex items-center gap-2.5 rounded-lg bg-[#e8f1fd] px-2 py-2">
                <Avatar initials="LB" className="bg-[#0078d4]" />
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-bold text-foreground">
                    {seekerName}
                  </span>
                  <span className="block truncate text-[12px] text-muted-foreground">
                    linda@montara.id
                  </span>
                </span>
              </div>
              <p className="pt-1.5 font-geist-mono text-[11.5px] text-muted-foreground">
                1 result in Montara
              </p>
            </>
          ) : (
            <p className="pt-2 text-[12.5px] text-muted-foreground">
              {isVisitor
                ? 'Visitors never search people.'
                : 'No results — you do not appear in search.'}
            </p>
          )}
        </section>

        <section
          aria-label="File presence vignette"
          className="rounded-xl bg-card p-4 shadow-xs xl:col-span-2"
        >
          <div className="flex items-center gap-2">
            <Marker n="3" active={presenceVisible} />
            <h4 className="text-[13px] font-bold text-foreground">
              Jamal opens a file you&apos;re editing
            </h4>
          </div>
          <div className="relative mt-2 flex flex-wrap items-center gap-3 rounded-lg bg-muted/50 px-3 py-2.5">
            <IconFileTypePdf className="size-[18px] shrink-0 text-[#c02626]" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13.5px] font-semibold text-foreground">
                Q4-board-deck.pdf
              </span>
              <span className="block truncate text-[12px] text-muted-foreground">
                WS 1 / Finance · Dropbox · 8.4 MB
              </span>
            </span>
            {presenceVisible ? (
              <span className="flex items-center gap-2 rounded-full bg-[#e8f7ef] py-1 pr-3 pl-1 text-[12.5px] font-semibold text-[#0f8a55]">
                <Avatar initials="LB" className="bg-[#0078d4]" />
                {shortName} is editing now
              </span>
            ) : (
              <span className="flex items-center gap-1.5 rounded-md bg-foreground px-2 py-[3px] text-[11px] font-semibold text-background">
                <IconLock className="size-[11px]" aria-hidden="true" />
                Hidden: activity status is off
              </span>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}

/**
 * Visibility card (Pen `Visibility Card`): 440px controls column with the
 * four numbered toggles + admin note, stage on the right. Viewer tab state
 * lives here so tabs actually switch the vignettes.
 */
export function VisibilityCard({
  draft,
  seekerName,
  onToggle,
}: {
  draft: Models.PrivacyPrefs
  seekerName: string
  onToggle: (key: PrivacyKey, value: boolean) => void
}) {
  return (
    <section
      aria-label="Who can see you"
      className="flex flex-wrap overflow-hidden rounded-2xl border border-border bg-card shadow-xs"
    >
      <div className="flex w-full max-w-[440px] flex-col gap-1 p-6 max-lg:max-w-none">
        <div className="flex flex-col gap-0.5">
          <h3 className="font-nunito text-[17px] font-bold text-foreground">Who can see you</h3>
          <p className="text-[12.5px] text-muted-foreground">
            Each switch changes the matching number in the preview.
          </p>
        </div>
        {TOGGLES.map((t) => (
          <div
            key={t.key}
            className="flex items-start gap-3 border-b border-border/60 py-3.5 last:border-b-0"
          >
            <Marker n={t.marker} active={draft[t.key]} />
            <div className="min-w-0 flex-1">
              <p
                className={cn(
                  'text-[14px] font-semibold',
                  draft[t.key] ? 'text-foreground' : 'text-muted-foreground'
                )}
              >
                {t.title}
              </p>
              <p className="text-[12px] leading-relaxed text-muted-foreground">{t.help}</p>
            </div>
            <Switch
              checked={draft[t.key]}
              onCheckedChange={(v) => onToggle(t.key, v)}
              aria-label={t.title}
            />
          </div>
        ))}
        <div className="mt-2 flex items-start gap-2 rounded-lg bg-muted/50 p-3">
          <IconInfoCircle
            className="mt-px size-[14px] shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <p className="text-[12px] leading-relaxed text-muted-foreground">
            Workspace admins always see your name in WS 1&apos;s audit log, whatever you choose
            here.
          </p>
        </div>
      </div>
      <VisibilityStage draft={draft} seekerName={seekerName} />
    </section>
  )
}

function VisibilityStage({
  draft,
  seekerName,
}: {
  draft: Models.PrivacyPrefs
  seekerName: string
}) {
  const [viewer, setViewer] = useState<ViewerKind>('member')
  return <Stage draft={draft} viewer={viewer} onViewer={setViewer} seekerName={seekerName} />
}
