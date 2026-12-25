import { Button } from '@cloudrive/shared/ui'
import { IconClock, IconDownload, IconEye, IconFileTypePdf, IconLock } from '@tabler/icons-react'

import type { Models } from '@/lib/api/models'

import { formatExpiry, TicketTag, TICKET_URL } from './sharing-parts'

/**
 * "What a visitor sees" specimen (Pen `Visitor Preview`): a mock browser
 * whose page reflects the draft ticket — file names shown/hidden, download
 * button enabled/disabled, expiry line, password note. Tags name the
 * ticket field each line comes from.
 */
export function VisitorPreview({ draft }: { draft: Models.SharingPrefs }) {
  const fileName = draft.show_file_names ? 'Q4-board-deck.pdf' : 'Shared file'
  return (
    <section aria-label="What a visitor sees" className="flex min-w-0 flex-col gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-[13px] font-bold text-muted-foreground">
          <IconEye className="size-[14px]" aria-hidden="true" />
          What a visitor sees
        </p>
        <p className="font-geist-mono text-[11px] text-muted-foreground">
          sample: Q4-board-deck.pdf
        </p>
      </div>
      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
        <div className="flex items-center gap-2.5 bg-muted/60 px-3 py-2.5">
          <span className="size-[10px] rounded-full bg-[#f87171]" aria-hidden="true" />
          <span className="size-[10px] rounded-full bg-[#fbbf24]" aria-hidden="true" />
          <span className="size-[10px] rounded-full bg-[#34d399]" aria-hidden="true" />
          <span className="flex h-[26px] min-w-0 flex-1 items-center gap-1.5 rounded-md bg-card px-2.5 text-[11.5px] text-muted-foreground">
            <IconLock className="size-[11px] shrink-0" aria-hidden="true" />
            <span className="truncate">{TICKET_URL}</span>
          </span>
        </div>
        <div className="flex flex-col gap-4 bg-muted/30 px-6 py-[22px]">
          <p className="flex items-center gap-2 text-[12.5px] font-semibold text-muted-foreground">
            <span className="flex size-6 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <IconFileTypePdf className="size-3.5" aria-hidden="true" />
            </span>
            Shared via Cloudrive
          </p>
          <div className="flex flex-col gap-3.5 rounded-xl border border-border bg-card p-[18px] shadow-xs">
            <div className="flex flex-wrap items-center gap-3">
              <span className="flex h-[52px] w-11 shrink-0 items-center justify-center rounded-md bg-[#fdecec] text-[11px] font-bold text-[#c02626]">
                PDF
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[17px] font-bold text-foreground">
                  {fileName}
                </span>
                <span className="text-[12.5px] text-muted-foreground">8.4 MB · 24 pages</span>
              </span>
              {draft.show_file_names ? <TicketTag label="FILE NAMES" /> : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                disabled={!draft.allow_downloads}
                className="h-[38px] rounded-full px-4 text-[13.5px] font-bold"
              >
                <IconDownload className="size-[15px]" aria-hidden="true" />
                Download
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="h-[38px] rounded-full px-4 text-[13.5px] font-semibold"
              >
                <IconEye className="size-[15px]" aria-hidden="true" />
                View in browser
              </Button>
              {draft.allow_downloads ? <TicketTag label="DOWNLOADS" /> : null}
              {!draft.allow_downloads ? (
                <span className="text-[11.5px] text-muted-foreground">
                  downloads off for new links
                </span>
              ) : null}
            </div>
          </div>
          <p className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
            <IconClock className="size-[13px] shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              {draft.valid_days === 0
                ? 'This link never expires'
                : `This link stops working on ${formatExpiry(draft.valid_days)}`}
            </span>
            <TicketTag label="VALID FOR" />
          </p>
          <p className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
            <IconLock className="size-[13px] shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              {draft.require_password
                ? 'Asks for the password you set when sharing'
                : 'Opened without sign-in or password'}
            </span>
            <TicketTag label="PASSWORD" />
          </p>
        </div>
      </div>
    </section>
  )
}
