import { cn } from '@cloudrive/shared/lib'
import { Switch } from '@cloudrive/shared/ui'
import { IconMail, IconScissors, IconUser } from '@tabler/icons-react'

import type { Models } from '@/lib/api/models'

type PathKey = 'members_only' | 'editors_reshare' | 'notify_shares'

const CONTROLS: Array<{
  key: PathKey
  letter: string
  title: string
  onSub: string
  offSub: string
}> = [
  {
    key: 'members_only',
    letter: 'A',
    title: 'Members only',
    onSub: 'On: outside emails blocked',
    offSub: 'Off: outside emails allowed',
  },
  {
    key: 'editors_reshare',
    letter: 'B',
    title: 'Editors can re-share',
    onSub: 'On: editors can pass it on',
    offSub: 'Off: shares stop at the editor',
  },
  {
    key: 'notify_shares',
    letter: 'C',
    title: 'Notify on new shares',
    onSub: 'On: you get an email',
    offSub: 'Off: no email',
  },
]

function Node({
  initials,
  name,
  sub,
  className,
  avatarClassName,
  ghost,
}: {
  initials: string
  name: string
  sub: string
  className?: string
  avatarClassName?: string
  ghost?: boolean
}) {
  return (
    <div
      className={cn(
        'flex items-center gap-2.5 rounded-full border border-border bg-card py-2 pr-3 pl-2 shadow-xs',
        ghost && 'bg-muted/60',
        className
      )}
    >
      <span
        className={cn(
          'flex size-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white',
          avatarClassName
        )}
        aria-hidden="true"
      >
        {ghost ? <IconUser className="size-[15px]" /> : initials.length > 2 ? <IconMail className="size-[15px]" /> : initials}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-[13px] font-bold text-foreground">{name}</span>
        <span className="block text-[11.5px] leading-snug text-muted-foreground">{sub}</span>
      </span>
    </div>
  )
}

/**
 * "Where a share can travel" (Pen `Share Path Card`): SVG edges from You to
 * Jamal / client / Sofia, dashed cut edge Jamal → Anyone else when re-share
 * is off, badges A/B/C bound to the three switches below. The people are
 * the design specimen — there is no share service yet to list real shares.
 */
export function SharePathCard({
  draft,
  onToggle,
}: {
  draft: Models.SharingPrefs
  onToggle: (key: PathKey, value: boolean) => void
}) {
  const outsideAllowed = !draft.members_only
  return (
    <section
      aria-label="Where a share can travel"
      className="flex min-w-0 flex-1 flex-col gap-3.5 rounded-2xl border border-border bg-card p-6 shadow-xs"
    >
      <div className="flex flex-col gap-0.5">
        <h3 className="font-nunito text-[17px] font-bold text-foreground">
          Where a share can travel
        </h3>
        <p className="text-[12.5px] text-muted-foreground">
          Sharing a file with people, not by link. Lines show who can pass it on.
        </p>
      </div>

      <div className="relative overflow-hidden rounded-xl border border-border bg-muted/30">
        <svg
          viewBox="0 0 772 250"
          className="block h-auto w-full"
          role="img"
          aria-label="Share diagram specimen"
        >
          <path
            d="M186 125 C 300 60, 380 55, 500 62"
            fill="none"
            stroke="#94a3b8"
            strokeWidth="2"
          />
          <path
            d="M186 125 C 320 130, 420 135, 548 132"
            fill="none"
            stroke="#d97706"
            strokeWidth="2"
          />
          <path
            d="M186 125 C 300 195, 380 205, 500 205"
            fill="none"
            stroke="#94a3b8"
            strokeWidth="2"
          />
          <path
            d="M545 52 C 585 55, 600 70, 615 72"
            fill="none"
            stroke={draft.editors_reshare ? '#0f8a55' : '#c02626'}
            strokeWidth="2"
            strokeDasharray={draft.editors_reshare ? undefined : '6 5'}
          />
        </svg>
        <div className="absolute top-[40%] left-[1%] w-[176px] max-w-[40%]">
          <Node initials="LB" name="Linda (you)" sub="Owner" avatarClassName="bg-[#0078d4]" />
        </div>
        <div className="absolute top-[10%] left-[46%] w-[190px] max-w-[44%]">
          <Node
            initials="JO"
            name="Jamal Ortiz"
            sub="Can edit · WS 1"
            avatarClassName="bg-[#e17100]"
          />
        </div>
        <div className="absolute top-[46%] left-[56%] w-[214px] max-w-[48%]">
          <Node
            initials="client@acme.co"
            name="client@acme.co"
            sub="Can view · outside Montara"
            avatarClassName="bg-[#f0a90e]"
            className={cn(
              'border-[#f0a90e]/50 bg-amber-50 dark:bg-amber-950/30',
              !outsideAllowed && 'opacity-40 saturate-0'
            )}
          />
        </div>
        <div className="absolute top-[74%] left-[46%] w-[190px] max-w-[44%]">
          <Node
            initials="SN"
            name="Sofia Nguyen"
            sub="Can view · WS 1"
            avatarClassName="bg-[#7f22fe]"
          />
        </div>
        <div className="absolute top-[16%] right-[2%] w-[150px] max-w-[34%]">
          <Node
            initials=""
            name="Anyone else"
            sub={draft.editors_reshare ? 'Jamal can add' : "Jamal can't add"}
            ghost
            avatarClassName="bg-[#cbd5e1]"
          />
        </div>
        {!draft.editors_reshare ? (
          <span
            className="absolute top-[13%] left-[71%] flex size-7 items-center justify-center rounded-full bg-[#fdecec] text-[#c02626]"
            aria-hidden="true"
          >
            <IconScissors className="size-[14px]" />
          </span>
        ) : null}
        <span
          className={cn(
            'absolute top-[52%] left-[30%] hidden rounded px-[7px] py-[2px] font-geist-mono text-[10.5px] font-bold md:block',
            outsideAllowed
              ? 'bg-[#fff7e6] text-[#b45309]'
              : 'bg-muted text-muted-foreground line-through'
          )}
        >
          A · {outsideAllowed ? 'OUTSIDE EMAILS ALLOWED' : 'OUTSIDE EMAILS BLOCKED'}
        </span>
        <span
          className={cn(
            'absolute top-[30%] left-[58%] hidden rounded px-[7px] py-[2px] font-geist-mono text-[10.5px] font-bold md:block',
            draft.editors_reshare ? 'bg-[#e8f7ef] text-[#0f8a55]' : 'bg-[#fdecec] text-[#c02626]'
          )}
        >
          B · {draft.editors_reshare ? 'RE-SHARE ON' : 'RE-SHARE OFF'}
        </span>
        {draft.notify_shares ? (
          <span className="absolute bottom-2 left-3 flex items-center gap-1.5 rounded-md bg-[#e8f7ef] px-[9px] py-[5px] font-geist-mono text-[10.5px] font-bold text-[#0f8a55]">
            <IconMail className="size-[13px]" aria-hidden="true" />
            C · EMAIL ON EACH SHARE
          </span>
        ) : null}
      </div>

      <div className="grid gap-2.5 md:grid-cols-3">
        {CONTROLS.map((c) => (
          <div
            key={c.key}
            className="flex items-center gap-2.5 rounded-xl border border-border bg-card p-3"
          >
            <span
              className="flex size-[22px] shrink-0 items-center justify-center rounded-md bg-foreground text-[11px] font-bold text-background"
              aria-hidden="true"
            >
              {c.letter}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[12.5px] font-bold text-foreground">
                {c.title}
              </span>
              <span className="block text-[11.5px] leading-snug text-muted-foreground">
                {draft[c.key] ? c.onSub : c.offSub}
              </span>
            </span>
            <Switch
              checked={draft[c.key]}
              onCheckedChange={(v) => onToggle(c.key, v)}
              aria-label={c.title}
            />
          </div>
        ))}
      </div>
    </section>
  )
}
