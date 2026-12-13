import { cn } from '@cloudrive/shared/lib'
import { IconCopy, IconFile, IconFileTypePdf, IconPhoto, IconPin } from '@tabler/icons-react'
import { toast } from 'sonner'

type LiveLink = {
  name: string
  meta: string
  icon: typeof IconFile
  chipClass: string
  warn?: boolean
  rowClass?: string
  metaClass?: string
}

/**
 * Design specimen rows (Pen `Live Links Card`). There is no public-link
 * service in the API yet, so these cannot be real links: copy/expire say
 * so instead of pretending to act. Swap for the links query when it lands.
 */
const LIVE_LINKS: LiveLink[] = [
  {
    name: 'Q4-board-deck.pdf',
    meta: '23 visits · expires 18 Dec',
    icon: IconFileTypePdf,
    chipClass: 'bg-[#e8f1fd] text-primary',
  },
  {
    name: 'brand/hero@2x.png',
    meta: '31 visits · expires 3 Jan',
    icon: IconPhoto,
    chipClass: 'bg-[#f1eafe] text-[#7c3aed]',
  },
  {
    name: 'invoices/INV-0411.pdf',
    meta: '4 visits · expires 21 Dec',
    icon: IconFileTypePdf,
    chipClass: 'bg-[#e6f7ef] text-[#0f8a55]',
  },
  {
    name: 'Team-Charter.md',
    meta: '3 visits · never expires\nmade before the 30-day default',
    icon: IconFile,
    chipClass: 'bg-[#fdefcb] text-[#b45309]',
    warn: true,
    rowClass: 'border border-[#f0a90e]/40 bg-[#fff7e6] dark:bg-amber-950/20',
    metaClass: 'text-[#b45309]',
  },
]

function unavailable(action: string) {
  toast.info('Public links are not available yet', {
    description: `${action} will work once the link service ships. These rows are the design specimen.`,
  })
}

export function LiveLinksCard() {
  return (
    <aside
      aria-label="Live links"
      className="flex w-full max-w-[400px] shrink-0 flex-col gap-2 rounded-2xl border border-border bg-card p-[18px] shadow-xs max-lg:max-w-none"
    >
      <div className="flex flex-col gap-[3px] pb-3">
        <div className="flex items-center justify-between gap-3">
          <h3 className="font-nunito text-[17px] font-bold text-foreground">Live links</h3>
          <span className="rounded-full bg-[#e8f1fd] px-[11px] py-1 font-geist-mono text-[10.5px] font-bold text-primary">
            4 STILL OPEN
          </span>
        </div>
        <p className="text-[12.5px] text-muted-foreground">
          Links you&apos;ve made that still open
        </p>
      </div>
      {LIVE_LINKS.map((link) => {
        const Icon = link.icon
        return (
          <div
            key={link.name}
            className={cn('flex items-center gap-3 rounded-xl px-3 py-2.5', link.rowClass)}
          >
            <span
              className={cn(
                'flex size-8 shrink-0 items-center justify-center rounded-lg',
                link.chipClass
              )}
            >
              <Icon className="size-4" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-bold text-foreground">
                {link.name}
              </span>
              <span
                className={cn(
                  'block text-[11.5px] whitespace-pre-line text-muted-foreground',
                  link.metaClass
                )}
              >
                {link.meta}
              </span>
              {link.warn ? (
                <span className="mt-1 inline-block rounded bg-card px-[9px] py-[3px] font-geist-mono text-[10px] font-bold text-[#b45309]">
                  NEVER EXPIRES
                </span>
              ) : null}
            </span>
            <button
              type="button"
              aria-label={`Copy link for ${link.name}`}
              onClick={() => unavailable('Copying a link')}
              className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground transition-colors hover:text-foreground"
            >
              <IconCopy className="size-[15px]" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label={`Expire link for ${link.name}`}
              onClick={() => unavailable('Expiring a link')}
              className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#fdecec] text-[#c02626] transition-opacity hover:opacity-80"
            >
              <IconPin className="size-[15px]" aria-hidden="true" />
            </button>
          </div>
        )
      })}
      <div className="flex-1" aria-hidden="true" />
      <button
        type="button"
        onClick={() => unavailable('Expiring all links')}
        className="flex h-10 items-center justify-center gap-2 rounded-full border border-[#c02626]/30 text-[13px] font-bold text-[#c02626] transition-colors hover:bg-[#fdecec]/60"
      >
        <IconPin className="size-[15px]" aria-hidden="true" />
        Expire all 4 links
      </button>
    </aside>
  )
}
