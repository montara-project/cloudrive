import { cn } from '@cloudrive/shared/lib'
import { Button } from '@cloudrive/shared/ui'
import { IconCloud, IconRefresh } from '@tabler/icons-react'
import { toast } from 'sonner'

import { APP_VERSION, SPECIMEN_SPECS, WHATS_NEW } from './help-parts'

/** Specimen month meters (Pen drums show 042.6 GB / 01204). No transfer
 *  telemetry endpoint exists yet, so these stay the design specimen. */
const TRANSFERS = { value: '042.6', unit: 'GB' }
const UPLOADS = { value: '01204', unit: '' }

function Drum({ digit, rolling }: { digit: string; rolling?: boolean }) {
  return (
    <span className="relative flex h-11 w-[34px] items-center justify-center overflow-hidden rounded-md bg-gradient-to-b from-zinc-700 via-zinc-900 to-zinc-950 text-[26px] font-bold text-zinc-100 shadow-inner">
      <span aria-hidden="true">{digit}</span>
      {rolling ? (
        <span
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0 translate-y-[55%] text-zinc-500"
        >
          {digit}
        </span>
      ) : null}
    </span>
  )
}

function Odometer({
  label,
  value,
  unit,
  reset,
}: {
  label: string
  value: string
  unit: string
  reset?: string
}) {
  const parts = value.split('.')
  return (
    <div className="flex flex-col gap-1.5">
      <p className="font-geist-mono text-[10.5px] tracking-[0.8px] text-[#5a6576]">{label}</p>
      <div
        className="flex items-center gap-1 rounded-lg bg-[#1b222d] p-[5px]"
        aria-label={`${label}: ${value} ${unit}`}
      >
        {parts[0].split('').map((d, i) => (
          <Drum
            key={`${label}-i-${i}`}
            digit={d}
            rolling={i === parts[0].length - 1 && parts.length === 1}
          />
        ))}
        {parts.length > 1 ? (
          <>
            <span className="px-px text-[24px] font-bold text-zinc-200" aria-hidden="true">
              .
            </span>
            <Drum digit={parts[1]} rolling />
          </>
        ) : null}
        {unit ? <span className="pl-1 text-[13px] font-bold text-zinc-400">{unit}</span> : null}
      </div>
      {reset ? (
        <p className="font-geist-mono text-[10px] tracking-[0.6px] text-[#5a6576]">{reset}</p>
      ) : null}
    </div>
  )
}

/**
 * Brushed-metal plate (Pen `Plate`): wordmark left, specimen specs middle,
 * odometers right. Version is real (web-ui package.json); build date,
 * region/gateway/connectors and month meters are the design specimen —
 * there is no version/telemetry endpoint yet.
 */
export function AboutPlate({ workspaceName }: { workspaceName: string }) {
  return (
    <section
      aria-label="About Cloudrive"
      className="relative overflow-hidden rounded-2xl border border-border bg-gradient-to-br from-zinc-100 via-zinc-200 to-zinc-300 shadow-xs dark:from-zinc-800 dark:via-zinc-900 dark:to-zinc-950"
    >
      <span
        aria-hidden="true"
        className="absolute top-2.5 left-2.5 size-3.5 rounded-full border border-zinc-400/60 bg-zinc-300/80"
      />
      <span
        aria-hidden="true"
        className="absolute top-2.5 right-2.5 size-3.5 rounded-full border border-zinc-400/60 bg-zinc-300/80"
      />
      <span
        aria-hidden="true"
        className="absolute bottom-2.5 left-2.5 size-3.5 rounded-full border border-zinc-400/60 bg-zinc-300/80"
      />
      <span
        aria-hidden="true"
        className="absolute right-2.5 bottom-2.5 size-3.5 rounded-full border border-zinc-400/60 bg-zinc-300/80"
      />
      <div className="flex flex-wrap items-start gap-6 px-6 py-5 sm:px-8">
        <div className="flex min-w-[220px] flex-col gap-2.5">
          <div className="flex items-center gap-3">
            <span className="flex size-11 items-center justify-center rounded-xl bg-primary text-primary-foreground">
              <IconCloud className="size-6" aria-hidden="true" />
            </span>
            <p className="text-[26px] font-extrabold tracking-[2px] text-[#2f3946] dark:text-zinc-100">
              CLOUDRIVE
            </p>
          </div>
          <p className="font-geist-mono text-[11px] tracking-[0.6px] text-[#4a5566] dark:text-zinc-400">
            WEB APP · STABLE CHANNEL · MADE IN {workspaceName.toUpperCase()}
          </p>
          <div className="mt-1 grid grid-cols-2 gap-x-6 gap-y-3">
            <div>
              <p className="font-geist-mono text-[10.5px] tracking-[0.6px] text-[#5a6576]">
                VERSION
              </p>
              <p className="text-[15px] font-semibold text-[#1f2733] dark:text-zinc-100">
                {APP_VERSION}
              </p>
            </div>
            <div>
              <p className="font-geist-mono text-[10.5px] tracking-[0.6px] text-[#5a6576] uppercase">Build</p>
              <p className="text-[15px] font-semibold text-[#1f2733] dark:text-zinc-100">
                4820 · 09 Dec 2026
              </p>
            </div>
          </div>
        </div>

        <div
          className="grid min-w-[320px] flex-1 grid-cols-2 gap-x-8 gap-y-3 sm:grid-cols-3"
          aria-label="Specimen deployment specs"
        >
          {SPECIMEN_SPECS.map((s) => (
            <div key={`${s.label}-${s.value}`}>
              <p className="font-geist-mono text-[10.5px] tracking-[0.6px] text-[#5a6576]">
                {s.label || ' '}
              </p>
              <p className="text-[15px] font-semibold text-[#1f2733] dark:text-zinc-100">
                {s.value}
              </p>
            </div>
          ))}
        </div>

        <div aria-hidden="true" className="hidden w-px self-stretch bg-zinc-400/50 lg:block" />

        <div className="flex flex-col gap-4">
          <Odometer label="TRANSFERRED THIS MONTH" value={TRANSFERS.value} unit={TRANSFERS.unit} />
          <Odometer
            label="UPLOADS THIS MONTH"
            value={UPLOADS.value}
            unit={UPLOADS.unit}
            reset="RESETS 1 JAN 2027"
          />
        </div>
      </div>
    </section>
  )
}

/** Update strip (Pen `Update Strip`): status is specimen copy; the check
 *  button says so instead of pretending to query a release service. */
export function UpdateStrip() {
  return (
    <section
      aria-label="Updates"
      className="flex flex-wrap items-center gap-3.5 rounded-xl border border-border bg-card px-4 py-3 shadow-xs"
    >
      <IconRefresh className="size-[18px] shrink-0 text-[#0f8a55]" aria-hidden="true" />
      <p className="text-[13.5px] font-semibold text-foreground">
        Up to date. {APP_VERSION} is the latest release, checked 4 min ago.
      </p>
      <p className="flex flex-wrap items-center gap-1.5 text-[12.5px] text-muted-foreground">
        New in {APP_VERSION}:
        {WHATS_NEW.map((item) => (
          <span
            key={item}
            className="rounded-md bg-muted px-[9px] py-[3px] text-[12px] font-medium text-foreground/80"
          >
            {item}
          </span>
        ))}
      </p>
      <Button
        size="sm"
        variant="outline"
        className="ml-auto h-[34px] shrink-0 rounded-full px-3.5 text-[13px] font-semibold"
        onClick={() =>
          toast.info('Updates are not checked yet', {
            description: 'There is no release service to ask. This strip is the design specimen.',
          })
        }
      >
        <IconRefresh className="size-[14px]" aria-hidden="true" />
        Check for updates
      </Button>
    </section>
  )
}

export function cnHelp(...parts: Array<string | false | undefined>) {
  return cn(...parts)
}
