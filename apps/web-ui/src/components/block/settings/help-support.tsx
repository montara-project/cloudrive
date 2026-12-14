import { Button } from '@cloudrive/shared/ui'
import {
  IconArrowRight,
  IconBook,
  IconCheck,
  IconFileText,
  IconPlus,
  IconStethoscope,
  IconTool,
  IconX,
} from '@tabler/icons-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { ARTICLES, DIAGNOSTIC_ITEMS } from './help-parts'

function unavailable(action: string) {
  toast.info('Not available yet', {
    description: `${action} will work once that service ships. These tiles are the design specimen.`,
  })
}

function TileHead({
  icon: Icon,
  title,
  sub,
  iconClassName,
}: {
  icon: typeof IconBook
  title: string
  sub: string
  iconClassName: string
}) {
  return (
    <div className="flex items-center gap-3">
      <span
        className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${iconClassName}`}
      >
        <Icon className="size-[18px]" aria-hidden="true" />
      </span>
      <span>
        <span className="block text-[16px] font-bold text-foreground">{title}</span>
        <span className="block text-[12.5px] text-muted-foreground">{sub}</span>
      </span>
    </div>
  )
}

/**
 * Support row (Pen `Support Row`): Help center (searchable articles,
 * specimen), Contact support (open ticket #CR-2291 specimen), Send
 * diagnostics (attach toggle is local state only — no ticket/diagnostics
 * service exists yet, Send says so).
 */
export function SupportRow() {
  const [attach, setAttach] = useState(false)
  const [query, setQuery] = useState('')
  const visible = ARTICLES.filter((a) => a.title.toLowerCase().includes(query.trim().toLowerCase()))

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <section
        aria-label="Help center"
        className="flex flex-col gap-3.5 rounded-2xl border border-border bg-card p-[22px] shadow-xs"
      >
        <TileHead
          icon={IconBook}
          title="Help center"
          sub="Guides and fixes, searchable."
          iconClassName="bg-[#e8f1fd] text-primary"
        />
        <label className="flex h-[38px] items-center gap-2 rounded-lg border border-border px-3">
          <IconFileText className="sr-only" aria-hidden="true" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder='Try "rotate access key"'
            aria-label="Search help articles"
            className="min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none placeholder:text-muted-foreground"
          />
        </label>
        {visible.map((a) => (
          <button
            key={a.title}
            type="button"
            onClick={() => unavailable('Opening a help article')}
            className="flex items-center gap-2.5 text-left"
          >
            <IconFileText
              className="size-[14px] shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
            <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-foreground">
              {a.title}
            </span>
            <span className="shrink-0 text-[12px] text-muted-foreground">{a.time}</span>
          </button>
        ))}
        {visible.length === 0 ? (
          <p className="text-[12.5px] text-muted-foreground">No guide matches “{query}”.</p>
        ) : null}
      </section>

      <section
        aria-label="Contact support"
        className="flex flex-col gap-3.5 rounded-2xl border border-border bg-card p-[22px] shadow-xs"
      >
        <TileHead
          icon={IconTool}
          title="Contact support"
          sub="A person replies within one business day."
          iconClassName="bg-[#e8f1fd] text-primary"
        />
        <div className="flex flex-col gap-1.5 rounded-xl bg-muted/50 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-geist-mono text-[12px] font-semibold text-muted-foreground">
              #CR-2291
            </span>
            <span className="rounded bg-[#fff7e6] px-2 py-[2px] text-[11.5px] font-semibold text-[#b45309]">
              Waiting on us
            </span>
          </div>
          <p className="text-[14px] font-semibold text-foreground">
            Upload stuck at 99% on OneDrive
          </p>
          <p className="text-[12px] text-muted-foreground">Opened 10 Dec · last reply 3 h ago</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            className="h-9 rounded-lg px-3.5 text-[13px] font-semibold"
            onClick={() => unavailable('Opening a new ticket')}
          >
            <IconPlus className="size-[14px]" aria-hidden="true" />
            New ticket
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-9 rounded-lg px-3.5 text-[13px] font-semibold"
            onClick={() => unavailable('Viewing a ticket')}
          >
            <IconArrowRight className="size-[14px]" aria-hidden="true" />
            View ticket
          </Button>
        </div>
      </section>

      <section
        aria-label="Send diagnostics"
        className="flex flex-col gap-3.5 rounded-2xl border border-border bg-card p-[22px] shadow-xs"
      >
        <TileHead
          icon={IconStethoscope}
          title="Send diagnostics"
          sub="Helps support reproduce a problem."
          iconClassName="bg-[#e8f1fd] text-primary"
        />
        <div className="flex items-center justify-between gap-3">
          <p className="text-[13.5px] font-semibold text-foreground">Attach to new tickets</p>
          <button
            type="button"
            role="switch"
            aria-checked={attach}
            aria-label="Attach diagnostics to new tickets"
            onClick={() => setAttach((v) => !v)}
            className={
              attach
                ? 'relative h-[22px] w-10 shrink-0 rounded-full bg-primary transition-colors'
                : 'relative h-[22px] w-10 shrink-0 rounded-full bg-muted transition-colors'
            }
          >
            <span
              className={
                attach
                  ? 'absolute top-[2px] right-[2px] size-[18px] rounded-full bg-white shadow-xs transition-all'
                  : 'absolute top-[2px] left-[2px] size-[18px] rounded-full bg-white shadow-xs transition-all'
              }
            />
          </button>
        </div>
        <ul className="flex flex-col gap-1.5">
          {DIAGNOSTIC_ITEMS.map((item) => (
            <li key={item.text} className="flex items-start gap-2 text-[12.5px]">
              {item.ok ? (
                <IconCheck
                  className="mt-px size-[14px] shrink-0 text-[#0f8a55]"
                  aria-hidden="true"
                />
              ) : (
                <IconX className="mt-px size-[14px] shrink-0 text-[#c02626]" aria-hidden="true" />
              )}
              <span className={item.ok ? 'text-foreground/80' : 'font-semibold text-[#c02626]'}>
                {item.text}
              </span>
            </li>
          ))}
        </ul>
        <Button
          size="sm"
          variant="outline"
          className="h-9 w-fit rounded-lg px-3.5 text-[13px] font-semibold"
          onClick={() => unavailable('Sending diagnostics')}
        >
          <IconStethoscope className="size-[14px]" aria-hidden="true" />
          Send once now
        </Button>
      </section>
    </div>
  )
}
