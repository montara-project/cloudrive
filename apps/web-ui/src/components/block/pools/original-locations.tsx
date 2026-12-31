import { cn, formatBytes, hrefToLocation } from '@cloudrive/shared/lib'
import {
  BusyLabel,
  Button,
  Progress,
  Sheet,
  SheetContent,
  SheetTrigger,
  SheetClose,
  SheetTitle,
  SheetDescription,
} from '@cloudrive/shared/ui'
import {
  IconStack2,
  IconDatabase,
  IconFolder,
  IconFolderShare,
  IconExternalLink,
  IconEye,
  IconAlertTriangle,
} from '@tabler/icons-react'
import { Link } from '@tanstack/react-router'

import type { Pool, PoolLocation } from '@/lib/api/models/pools'

import driveLogo from '@/assets/googleDrive.svg'

import { GoogleAccount, primaryButton } from '../drive/shared-controls'
import { ConnectionDialog } from '../storage/connection-dialog'
import { PoolDistributionCard } from './pool-distribution'
import { accountLabel, memberStatus, percent, poolDriveUrl, poolViewHref } from './pool-model'
import { chartColors, freeSpace, Notice, poolOutline } from './pool-parts'

export const driveTheme =
  'text-sm font-nunito text-[#14243c] [--muted-foreground:#465f7c] [--primary:#0078d4] dark:text-foreground dark:[--muted-foreground:#d1dbea] dark:[--primary:#9addff]'

export function DriveIcon() {
  return (
    <span
      aria-hidden
      className="relative mb-1.5 mr-1.5 inline-grid place-items-center size-[38px] shrink-0 rounded-[10px] bg-primary/[0.07] text-primary group-aria-[current=page]:bg-background group-aria-[current=page]:text-emerald-700"
    >
      <IconStack2 className="size-6" />
      <img src={driveLogo} alt="" className="absolute size-[19px] -right-1.5 -bottom-1.5" />
    </span>
  )
}

export function shortcutLabel(count: number, partial = false) {
  return count + (partial ? '+' : '') + (count === 1 && !partial ? ' shortcut' : ' shortcuts')
}
type Props = {
  wsId: string
  orgId: string
  pool: Pool
  rows?: PoolLocation[]
  partial: boolean
  error: unknown
  retry: () => void
}

export function OriginalLocations({
  wsId,
  orgId,
  pool,
  rows: locations,
  partial,
  error,
  retry,
}: Props) {
  const shortcuts = locations?.filter((r) => r.shortcut).length ?? 0
  const originals = (locations?.length ?? 0) - shortcuts
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="outline" className={poolOutline}>
          <IconEye />
          Show originals
          {locations && (
            <span className="rounded-full bg-muted px-1.5 text-xs tabular-nums text-muted-foreground">
              {locations.length}
              {partial && '+'}
            </span>
          )}
        </Button>
      </SheetTrigger>
      <SheetContent
        className={cn(driveTheme, 'gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-lg')}
      >
        <SheetTitle className="flex items-center min-h-[68px] border-b px-5 sm:px-7 font-extrabold text-lg">
          Original locations
        </SheetTitle>
        <div className="scrollbar-seamless flex-1 min-h-0 overflow-y-auto space-y-6 p-5 sm:p-7 sm:pt-6">
          <div className="flex items-center gap-3">
            <DriveIcon />
            <div className="min-w-0 wrap-anywhere">
              <h2 className="text-[21px] font-black">{pool.name}</h2>
              <SheetDescription className="mt-1">
                {pool.folder_name}
                {locations &&
                  ' · ' +
                    originals +
                    ' original ' +
                    (originals === 1 ? 'folder' : 'folders') +
                    ' and ' +
                    shortcutLabel(shortcuts, partial)}
              </SheetDescription>
            </div>
          </div>
          {error ? (
            <Notice error={error} retry={retry} />
          ) : !locations ? (
            <BusyLabel>Checking original locations…</BusyLabel>
          ) : (
            <>
              {partial && (
                <div
                  role="status"
                  className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground"
                >
                  Some locations could not be checked.
                  <Button size="sm" variant="outline" onClick={retry}>
                    Try again
                  </Button>
                </div>
              )}
              {locations.length ? (
                <ul className="divide-y rounded-xl border">
                  {locations.map((row) => {
                    const member = pool.members.find((m) => m.account_id === row.account_id)!
                    const Icon = row.shortcut ? IconFolderShare : IconFolder
                    const kind = row.shortcut ? 'Shortcut' : 'Original folder'
                    const path = 'My Drive / ' + row.path.split('/').join(' / ')
                    return (
                      <li key={row.account_id + ':' + row.id}>
                        <a
                          href={poolDriveUrl(row.id)}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={
                            'Open ' +
                            kind +
                            ' in Google Drive · ' +
                            accountLabel(member) +
                            ' · ' +
                            path
                          }
                          className="flex items-center gap-3 px-3.5 py-3 min-h-[76px] hover:bg-primary/5 focus-visible:ring-2"
                        >
                          <GoogleAccount />
                          <div className="min-w-0 flex-1 wrap-anywhere">
                            <div className="flex flex-wrap gap-x-2.5 gap-y-1 items-center">
                              <strong title={accountLabel(member)} className="font-extrabold">
                                {member.display_name}
                              </strong>
                              <span className="inline-flex items-center gap-2 text-[13px] font-semibold text-muted-foreground">
                                <Icon className="size-4 text-primary" />
                                {kind}
                              </span>
                            </div>
                            <p className="mt-1 text-[13px] text-muted-foreground">{path}</p>
                          </div>
                          <IconExternalLink className="size-4 shrink-0 text-primary" />
                        </a>
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <p className="text-muted-foreground">No original locations could be verified.</p>
              )}
            </>
          )}
          <Storage pool={pool} wsId={wsId} />
          <div className="[&>section]:p-4 [&_h2]:text-[17px] [&_ul]:space-y-3 [&_li]:space-y-1">
            <PoolDistributionCard
              pool={pool}
              wsId={wsId}
              filesReady
              colors={
                new Map(
                  pool.members.map((m, i) => [m.account_id, chartColors[i % chartColors.length]])
                )
              }
            />
          </div>
        </div>
        <footer className="border-t flex flex-wrap items-center justify-end gap-3 py-4 px-4 sm:px-7 max-sm:[&>*]:px-3">
          <SheetClose asChild>
            <Button
              variant="outline"
              className={poolOutline + ' h-10 rounded-full px-5 text-primary'}
            >
              Close
            </Button>
          </SheetClose>
          <Button asChild className={primaryButton}>
            <Link {...hrefToLocation(poolViewHref(pool.id, { orgId, wsId, view: 'overview' }))}>
              <IconDatabase />
              Open pool overview
            </Link>
          </Button>
        </footer>
      </SheetContent>
    </Sheet>
  )
}

function Storage({ pool, wsId }: { pool: Pool; wsId: string }) {
  const connected = pool.members.filter((m) => m.status === 'ok' || m.status === 'read_only')
  const best = connected
    .filter((m) => m.can_upload && m.free_bytes !== null)
    .sort((a, b) => b.free_bytes! - a.free_bytes!)[0]
  const total = connected[0]?.total_bytes
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-extrabold">Storage used</h3>
        <strong className="text-primary">{freeSpace(pool.capacity.free_bytes)} free</strong>
      </div>
      <ul className="space-y-2.5">
        {pool.members.map((m) => {
          const value = percent(m.used_bytes, m.total_bytes)
          return (
            <li
              key={m.account_id}
              className="grid items-center gap-2 grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[8rem_minmax(0,1fr)_6.5rem] text-[13px]"
            >
              <strong className="wrap-anywhere max-sm:col-span-full">{m.display_name}</strong>
              {m.status === 'disconnected' ? (
                <>
                  <span className="inline-flex items-center gap-2 text-amber-800 dark:text-amber-200">
                    <IconAlertTriangle className="size-4" />
                    Disconnected
                  </span>
                  <ConnectionDialog wsId={wsId}>
                    <Button
                      variant="ghost"
                      className="justify-self-end px-0 h-6 max-md:h-11 font-extrabold text-primary text-[13px]"
                    >
                      Reconnect
                    </Button>
                  </ConnectionDialog>
                </>
              ) : (
                <>
                  {value === null ? (
                    <span className="text-muted-foreground">
                      {m.status === 'ok' ? 'Unavailable' : memberStatus[m.status]}
                    </span>
                  ) : (
                    <Progress
                      value={value}
                      aria-label={'Storage used by ' + m.display_name}
                      indicatorClassName={value >= 90 ? 'bg-amber-500' : 'bg-[#3294e7]'}
                    />
                  )}
                  <span className="justify-self-end text-muted-foreground font-semibold">
                    {freeSpace(m.free_bytes)} free
                  </span>
                </>
              )}
            </li>
          )
        })}
      </ul>
      <p className="text-[13px] text-muted-foreground">
        {total != null &&
          connected.every((m) => m.total_bytes === total) &&
          'Each connected account has ' + formatBytes(total) + '. '}
        {best &&
          best.display_name +
            ' has the most ' +
            (connected.some((m) => m.free_bytes === null) ? 'reported ' : '') +
            'free space for uploads.'}
      </p>
    </section>
  )
}
