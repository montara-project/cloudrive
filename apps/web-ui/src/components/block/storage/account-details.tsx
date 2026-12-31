import { formatBytes, toastAxiosError } from '@cloudrive/shared/lib'
import { Button, Sheet, SheetContent, SheetTitle, SheetDescription } from '@cloudrive/shared/ui'
import {
  IconKey,
  IconExternalLink,
  IconPencil,
  IconChevronLeft,
  IconChevronRight,
  IconX,
  IconCircleCheck,
  IconAlertCircle,
  IconPin,
  IconPinned,
  IconChevronDown,
} from '@tabler/icons-react'
import { useMutation } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'

import dropbox from '@/assets/dropbox.svg'
import google from '@/assets/googleDrive.svg'
import oneDrive from '@/assets/oneDrive.svg'
import { AccountIcon } from '@/components/layout/account-identity'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'
import { useSyncHistory } from '@/lib/api/queries/sync'

import { primaryButton } from '../drive/shared-controls'
import { since, type Entry } from './directory-model'
import { EditStorageAccountForm } from './form'
import { useRowActions } from './row-actions'
import { accountBrand } from './storage-source'

export function Pin({
  row,
  pinned,
  toggle,
}: {
  row: Entry
  pinned: boolean
  toggle: (id: string) => void
}) {
  const Icon = pinned ? IconPinned : IconPin
  return (
    <button
      className={
        'core-action inline-grid shrink-0 cursor-pointer place-items-center rounded-md hover:bg-muted ' +
        (pinned ? 'text-primary' : 'text-muted-foreground/60')
      }
      aria-label={(pinned ? 'Unpin ' : 'Pin ') + row.name}
      aria-pressed={pinned}
      onClick={() => toggle(row.a.id)}
    >
      <Icon className="size-4" />
    </button>
  )
}
export function Logo({ row }: { row: Entry }) {
  const p = row.provider
  const logo =
    p?.slug === 'google_drive'
      ? google
      : p?.slug === 'dropbox'
        ? dropbox
        : p?.slug === 'onedrive'
          ? oneDrive
          : null
  if (logo)
    return (
      <span>
        <img className="size-[18px] shrink-0" src={logo} alt="" />
      </span>
    )
  return (
    <AccountIcon
      slug={p?.slug}
      provider={p?.name}
      protocol={p?.protocol}
      brand={accountBrand(row.a, p?.slug, p?.protocol)}
    />
  )
}
export function Usage({ row, detail = false }: { row: Entry; detail?: boolean }) {
  const u = row.a.usage
  if (!u) return <div className="text-muted-foreground">Not checked</div>
  const used = (u.partial ? '≥ ' : '') + formatBytes(u.used_bytes)
  const total = u.total_bytes
  if (!total)
    return (
      <div>
        <strong>{used} used</strong>
        <div className="text-xs text-muted-foreground">Quota unknown</div>
      </div>
    )
  const percent = Math.round((100 * u.used_bytes) / total)
  const limit = formatBytes(total)
  const bar = (
    <div
      className={
        'overflow-hidden rounded-full bg-muted ' +
        (detail ? 'h-2.5 my-2.5' : 'h-[5px] mt-1 max-w-36')
      }
    >
      <div
        className={
          'h-full rounded-full ' +
          (row.status === 'signin'
            ? 'bg-slate-400'
            : row.status === 'near'
              ? 'bg-amber-500'
              : 'bg-[#409ae6]')
        }
        style={{ width: Math.min(100, percent) + '%' }}
      />
    </div>
  )
  return detail ? (
    <>
      <strong className="float-right">{percent}%</strong>
      {bar}
      <div className="flex justify-between flex-wrap gap-1">
        <strong>
          {used} of {limit} used
        </strong>
        {!u.partial && (
          <span className="text-muted-foreground">
            {formatBytes(Math.max(0, total - u.used_bytes))} available
          </span>
        )}
      </div>
    </>
  ) : (
    <>
      <strong>
        {used.replace(' ' + limit.split(' ')[1], '')} / {limit}
      </strong>
      {bar}
    </>
  )
}
export function AccountDetails({
  row,
  ws,
  previous,
  next,
  close,
  toggle,
  pinned,
  refresh,
}: {
  row: Entry
  ws: string
  previous?: () => void
  next?: () => void
  close: () => void
  toggle: (id: string) => void
  pinned: boolean
  refresh: (id: string) => void
}) {
  const { workspace, orgId } = useWorkspaceContext()
  const { a, name, provider: p, providerName, identity, pools } = row
  const authorize = useMutation(queries.storageAccounts.authorizeOAuth())
  const { menu, dialogs } = useRowActions(ws, refresh)
  const [editing, setEditing] = useState(false)
  const history = useSyncHistory(ws, a.id, 1, [])
  const oauth = p?.auth_type === 'oauth2'
  const disabled = !p || p.connect_restricted
  const reconnect = () => {
    if (oauth) authorize.mutate({ providerSlug: p.slug, wsId: ws }, { onError: toastAxiosError })
    else setEditing(true)
  }
  return (
    <Sheet open onOpenChange={(open) => !open && close()}>
      <SheetContent
        showCloseButton={false}
        className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-[480px] font-nunito text-sm text-[#14243c] [--primary:#0078d4] [--muted-foreground:#465f7c] dark:text-foreground dark:[--muted-foreground:#d1dbea] dark:[--primary:#9addff]"
      >
        <header className="flex min-h-[68px] items-center gap-1 border-b pl-5 sm:pl-7 pr-4">
          <SheetTitle className="mr-auto font-extrabold text-lg">Account details</SheetTitle>
          <Button
            size="icon"
            variant="ghost"
            aria-label="Previous account"
            disabled={!previous}
            onClick={previous}
          >
            <IconChevronLeft />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            aria-label="Next account"
            disabled={!next}
            onClick={next}
          >
            <IconChevronRight />
          </Button>
          <span className="mx-1 h-5 border-l" />
          <Button variant="ghost" size="icon" aria-label="Close details" onClick={close}>
            <IconX />
          </Button>
        </header>
        <div className="scrollbar-seamless min-h-0 flex-1 overflow-auto space-y-7 p-5 sm:p-7 wrap-anywhere [&_h3]:font-extrabold [&_h3]:text-base">
          <div className="flex items-center gap-2">
            <span className="mr-1 grid size-[52px] place-items-center rounded-xl border shrink-0 [&>span]:scale-150">
              <Logo row={row} />
            </span>
            <div className="min-w-0 mr-auto">
              <h2 className="text-[21px] font-black">{name}</h2>
              <SheetDescription>{identity || providerName}</SheetDescription>
            </div>
            <Pin row={row} pinned={pinned} toggle={toggle} />
            {menu(a, name, p)}
          </div>
          {row.status === 'signin' && (
            <section className="space-y-3 p-4 rounded-xl bg-[#fff6f2] border border-red-200 text-red-900 dark:bg-red-950/30 dark:text-red-200 dark:border-red-900">
              <h3 className="flex items-center gap-2 text-red-700 dark:text-red-300">
                <IconKey className="size-5" />
                {oauth ? 'Sign in again to resume syncing' : 'Check account credentials'}
              </h3>
              <p className="leading-relaxed">
                {providerName} {a.status === 'expired' ? 'access expired.' : 'needs attention.'}{' '}
                {a.last_synced_at
                  ? 'Files reflect the last sync, ' + since(a.last_synced_at) + '.'
                  : ''}{' '}
                {oauth && 'Choose the same account.'}
              </p>
              <Button
                className={primaryButton}
                disabled={disabled || authorize.isPending || (oauth && !p.oauth?.configured)}
                onClick={reconnect}
              >
                <IconExternalLink />
                Reconnect {providerName}
              </Button>
              {(disabled || (oauth && !p.oauth?.configured)) && (
                <p>Reconnection is unavailable for this provider.</p>
              )}
            </section>
          )}
          <section>
            <h3>Connection</h3>
            <dl className="[&>div]:flex [&>div]:items-center [&>div]:justify-between [&>div]:gap-3 [&>div]:min-h-[46px] [&>div]:border-b [&_dt]:text-muted-foreground [&_dd]:font-bold [&_dd]:text-right">
              <div>
                <dt>Provider</dt>
                <dd>{providerName}</dd>
              </div>
              <div>
                <dt>Storage pool</dt>
                <dd>
                  {pools.length
                    ? pools.map((pool) => (
                        <Link
                          key={pool.id}
                          className="flex items-center justify-end gap-1 hover:text-primary"
                          to="/pools"
                          search={{ ws, org: orgId, pool: pool.id }}
                        >
                          {pool.name}
                          <IconChevronDown className="size-4 -rotate-90" />
                        </Link>
                      ))
                    : '—'}
                </dd>
              </div>
              <div>
                <dt>Workspace</dt>
                <dd>{workspace?.name}</dd>
              </div>
              <div>
                <dt>Last successful sync</dt>
                <dd title={a.last_synced_at ?? undefined}>{since(a.last_synced_at)}</dd>
              </div>
            </dl>
          </section>
          <section>
            <h3 className="inline-block">Storage at last check</h3>
            <Usage row={row} detail />
            {a.status === 'active' && p?.is_active && (
              <Link
                className="mt-3 block font-bold text-primary"
                to="/drive"
                search={{ ws, org: orgId, account: a.id }}
              >
                Open files
              </Link>
            )}
          </section>
          <section className="space-y-3">
            <h3>Recent activity</h3>
            {history.isError
              ? 'Activity unavailable'
              : history.isPending
                ? 'Loading activity…'
                : !history.data.data.length
                  ? 'No recent activity'
                  : history.data.data.slice(0, 3).map((e, i) => (
                      <div key={i} className="flex gap-2 items-center">
                        {e.reason ? (
                          <IconAlertCircle className="size-4 text-red-600 shrink-0" />
                        ) : (
                          <IconCircleCheck className="size-4 text-emerald-600 shrink-0" />
                        )}
                        <strong className="mr-auto first-letter:uppercase">
                          {e.action.replaceAll('_', ' ')}
                          {e.reason ? ' · ' + e.reason.replaceAll('_', ' ') : ''}
                        </strong>
                        <time className="text-muted-foreground shrink-0" dateTime={e.created_at}>
                          {since(e.created_at)}
                        </time>
                      </div>
                    ))}
          </section>
        </div>
        <footer className="flex items-center justify-between p-4 sm:px-7 border-t">
          <Button variant="outline" disabled={disabled} onClick={() => setEditing(true)}>
            <IconPencil />
            Edit account
          </Button>
          <Button variant="outline" onClick={close}>
            Close
          </Button>
        </footer>
        {dialogs}
        {editing && p && (
          <EditStorageAccountForm
            wsId={ws}
            record={a}
            provider={p}
            open
            onOpenChange={setEditing}
          />
        )}
      </SheetContent>
    </Sheet>
  )
}
