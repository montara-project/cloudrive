import { cn } from '@cloudrive/shared/lib'
import { Switch } from '@cloudrive/shared/ui'
import { IconDownload, IconLink, IconLock, IconTags } from '@tabler/icons-react'
import QRCode from 'qrcode'
import { useEffect, useState } from 'react'

import type { Models } from '@/lib/api/models'

import { formatExpiry, TICKET_CODE, TICKET_URL, VALID_OPTIONS, validLabel } from './sharing-parts'

type FieldKey = 'anyone_with_link' | 'allow_downloads' | 'require_password' | 'show_file_names'

const FIELDS: Array<{
  key: FieldKey
  label: string
  icon: typeof IconLink
  onLabel: string
  offLabel: string
}> = [
  {
    key: 'anyone_with_link',
    label: 'WHO CAN OPEN',
    icon: IconLink,
    onLabel: 'Anyone with the link',
    offLabel: 'Only people I share with',
  },
  {
    key: 'allow_downloads',
    label: 'DOWNLOADS',
    icon: IconDownload,
    onLabel: 'Allowed',
    offLabel: 'View only',
  },
  {
    key: 'require_password',
    label: 'PASSWORD',
    icon: IconLock,
    onLabel: 'Required',
    offLabel: 'None',
  },
  {
    key: 'show_file_names',
    label: 'FILE NAMES',
    icon: IconTags,
    onLabel: 'Shown to visitors',
    offLabel: 'Hidden',
  },
]

function TicketField({
  fieldKey,
  label,
  icon: Icon,
  onLabel,
  offLabel,
  value,
  onChange,
}: {
  fieldKey: FieldKey
  label: string
  icon: typeof IconLink
  onLabel: string
  offLabel: string
  value: boolean
  onChange: (key: FieldKey, value: boolean) => void
}) {
  return (
    <div className="flex flex-1 items-center gap-2.5 py-3">
      <div className="flex min-w-0 flex-1 flex-col gap-[3px]">
        <p className="font-geist-mono text-[10px] tracking-[0.6px] text-muted-foreground">
          {label}
        </p>
        <div
          className={cn(
            'flex items-center gap-1.5',
            value ? 'text-foreground' : 'text-muted-foreground'
          )}
        >
          <Icon className="size-[14px] shrink-0" aria-hidden="true" />
          <span className="truncate text-[15px] font-bold">{value ? onLabel : offLabel}</span>
        </div>
      </div>
      <Switch checked={value} onCheckedChange={(v) => onChange(fieldKey, v)} aria-label={label} />
    </div>
  )
}

/** QR for the sample ticket URL — generated in-browser, 118px stub. */
function TicketQr() {
  const [src, setSrc] = useState('')
  useEffect(() => {
    let alive = true
    QRCode.toDataURL(`https://${TICKET_URL}`, { width: 236, margin: 0, errorCorrectionLevel: 'M' })
      .then((url) => alive && setSrc(url))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])
  return (
    <div className="size-[118px] overflow-hidden rounded-[2px] bg-white">
      {src ? <img src={src} alt={`QR code for ${TICKET_URL}`} className="size-full" /> : null}
    </div>
  )
}

/**
 * The default-link ticket (Pen `Link Ticket`, 700x372): blue band with the
 * sample URL, four switch fields, validity ruler, perforated QR stub.
 */
export function SharingTicket({
  draft,
  onToggle,
  onValidDays,
}: {
  draft: Models.SharingPrefs
  onToggle: (key: FieldKey, value: boolean) => void
  onValidDays: (days: Models.SharingValidDays) => void
}) {
  const activeIndex = VALID_OPTIONS.findIndex((o) => o.days === draft.valid_days)
  const pct = activeIndex < 0 ? 40 : (activeIndex / (VALID_OPTIONS.length - 1)) * 100
  return (
    <section
      aria-label="Default link ticket"
      className="relative flex w-full min-w-0 max-w-[700px] overflow-hidden rounded-2xl border border-border bg-card shadow-xs"
    >
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 bg-primary px-5 py-3 text-primary-foreground">
          <div className="min-w-0">
            <p className="font-geist-mono text-[10.5px] tracking-[0.6px] text-white/80">
              CLOUDRIVE · PUBLIC LINK
            </p>
            <p className="truncate text-[15px] font-bold">{TICKET_URL}</p>
          </div>
          <p className="font-geist-mono text-[10.5px] font-extrabold tracking-[0.6px]">
            DEFAULT FOR NEW LINKS
          </p>
        </div>
        <div className="grid sm:grid-cols-2">
          <div className="px-4 sm:border-r sm:border-border/60">
            <TicketField
              fieldKey={FIELDS[0].key}
              label={FIELDS[0].label}
              icon={FIELDS[0].icon}
              onLabel={FIELDS[0].onLabel}
              offLabel={FIELDS[0].offLabel}
              value={draft.anyone_with_link}
              onChange={onToggle}
            />
            <TicketField
              fieldKey={FIELDS[2].key}
              label={FIELDS[2].label}
              icon={FIELDS[2].icon}
              onLabel={FIELDS[2].onLabel}
              offLabel={FIELDS[2].offLabel}
              value={draft.require_password}
              onChange={onToggle}
            />
          </div>
          <div className="px-4">
            <TicketField
              fieldKey={FIELDS[1].key}
              label={FIELDS[1].label}
              icon={FIELDS[1].icon}
              onLabel={FIELDS[1].onLabel}
              offLabel={FIELDS[1].offLabel}
              value={draft.allow_downloads}
              onChange={onToggle}
            />
            <TicketField
              fieldKey={FIELDS[3].key}
              label={FIELDS[3].label}
              icon={FIELDS[3].icon}
              onLabel={FIELDS[3].onLabel}
              offLabel={FIELDS[3].offLabel}
              value={draft.show_file_names}
              onChange={onToggle}
            />
          </div>
        </div>
        <div className="px-4 pt-1 pb-4 sm:px-5">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="font-geist-mono text-[10px] tracking-[0.6px] text-muted-foreground">
                VALID FOR
              </p>
              <p className="text-[15px] font-bold text-foreground">
                {validLabel(draft.valid_days)}
              </p>
            </div>
            <p className="text-[11.5px] text-muted-foreground">
              a link made today expires {formatExpiry(draft.valid_days)}
            </p>
          </div>
          <div
            className="relative mt-3 h-[18px] cursor-pointer"
            aria-hidden="true"
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect()
              const ratio = (e.clientX - rect.left) / rect.width
              const idx = Math.min(
                VALID_OPTIONS.length - 1,
                Math.max(0, Math.round(ratio * (VALID_OPTIONS.length - 1)))
              )
              onValidDays(VALID_OPTIONS[idx].days)
            }}
          >
            <div
              className="absolute top-[7px] right-0 left-0 h-1 rounded-full bg-muted"
              aria-hidden="true"
            />
            <div
              className="absolute top-[7px] left-0 h-1 rounded-full bg-primary"
              style={{ width: `${pct}%` }}
              aria-hidden="true"
            />
            <div
              className="absolute top-0 size-[18px] -translate-x-1/2 rounded-full border-2 border-primary bg-white shadow-xs"
              style={{ left: `${pct}%` }}
              aria-hidden="true"
            />
          </div>
          <div className="relative mt-1 flex h-4 justify-between" aria-hidden="true">
            {VALID_OPTIONS.map((o) => (
              <button
                key={o.label}
                type="button"
                role="radio"
                aria-checked={draft.valid_days === o.days}
                onClick={() => onValidDays(o.days)}
                className={cn(
                  'text-[11px]',
                  draft.valid_days === o.days
                    ? 'font-bold text-primary'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div
        aria-hidden="true"
        className="hidden w-0 shrink-0 border-l-2 border-dashed border-border sm:block"
      />
      <div className="hidden w-[142px] shrink-0 flex-col items-center gap-2.5 px-3 py-5 text-center sm:flex">
        <p className="font-geist-mono text-[10px] tracking-[0.8px] text-muted-foreground">
          SCAN TO OPEN
        </p>
        <TicketQr />
        <p className="text-[13px] font-bold text-foreground">{TICKET_CODE}</p>
        <p className="text-[11.5px] leading-relaxed text-muted-foreground">
          Opens in browser
          <br />
          No sign-in
        </p>
      </div>
    </section>
  )
}
