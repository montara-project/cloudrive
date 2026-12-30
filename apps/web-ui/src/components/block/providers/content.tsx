import { cn, formatBytes } from '@cloudrive/shared/lib'
import { Button, Skeleton } from '@cloudrive/shared/ui'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight, Info, Plus, Server } from 'lucide-react'
import { parseAsString, useQueryStates } from 'nuqs'

import type { ProviderPreset } from '@/lib/api/dtos/provider-presets'
import type { Models } from '@/lib/api/models'

import { queries } from '@/lib/api/queries'

import { cloudDrive, cloudOptions } from '../storage/cloud-drives'
import { connectionProviders } from '../storage/connection-providers'
import { providerGuide } from '../storage/provider-guides'
import { StorageStatus } from '../storage/status'
import { accountBrand } from '../storage/storage-source'
import { AddProvider } from './add-provider'
import { logos, providerUsage } from './model'

type Props = {
  wsId: string
  name: string
  providers: Models.Provider[]
  connect: (id: string, preset?: ProviderPreset) => void
}
const action = 'h-[38px] rounded-full px-4 text-[14px] font-extrabold text-primary shadow-none'
const order = new Map(Array.from(connectionProviders.keys(), (slug, i) => [slug, i]))
function Count({ value }: { value: number }) {
  return (
    <span className="inline-grid size-6 place-items-center rounded-md bg-muted text-sm text-muted-foreground">
      {value}
    </span>
  )
}
function ProviderLabel({
  provider,
  preset,
  method,
}: {
  provider?: Models.Provider
  preset?: ProviderPreset
  method?: string
}) {
  const info = provider && connectionProviders.get(provider.slug)
  const src = preset ? logos[preset.kind] : info?.src
  return (
    <div className="flex min-w-0 items-center gap-3.5">
      {src ? <img src={src} width="26" height="26" alt="" /> : <Server size={24} />}
      <div>
        <strong className="text-[16px] font-extrabold">
          {preset?.name ??
            (provider?.slug === 'smb' ? 'SMB / Network share' : (info?.name ?? provider?.name))}
        </strong>
        {method && <p className="text-sm text-muted-foreground">{method}</p>}
      </div>
    </div>
  )
}
function ConnectedUsage({ rows }: { rows: Models.StorageAccount[] }) {
  const { used, limit, unknown, partial } = providerUsage(rows)
  const known = rows.filter((a) => a.usage)
  return (
    <div>
      <strong>{known.length ? (partial ? '≥ ' : '') + formatBytes(used) : 'Not checked'}</strong>
      <p className="text-sm text-muted-foreground">
        {!unknown
          ? 'of ' + formatBytes(limit)
          : known.length === 1 && rows.length > 1
            ? known[0].display_name + ' only'
            : unknown + ' unknown quota' + (unknown === 1 ? '' : 's')}
      </p>
    </div>
  )
}
const grid = 'grid items-center gap-3 px-4 py-4 @4xl:px-[22px] @4xl:py-2'
const header =
  'hidden min-h-[44px] bg-[#f6f9fc] text-sm font-extrabold text-muted-foreground @4xl:grid dark:bg-muted'
const connectedGrid = ' @4xl:grid-cols-[1fr_1.18fr_.76fr_1fr_154px]'
export default function ProviderContent({ wsId, name, providers, connect }: Props) {
  const accounts = useQuery(queries.storageAccounts.all(wsId))
  const presets = useQuery(queries.providers.presets(wsId))
  const [, setView] = useQueryStates({
    view: parseAsString,
    provider: parseAsString,
    status: parseAsString,
    page: parseAsString,
    q: parseAsString,
    sort: parseAsString,
    dir: parseAsString,
  })
  if (accounts.isPending || presets.isPending) return <Skeleton className="h-64" />
  const sorted = [...providers].sort(
    (a, b) => (order.get(a.slug) ?? order.size) - (order.get(b.slug) ?? order.size)
  )
  const groups = sorted.map((provider) => ({
    provider,
    rows: (accounts.data?.data ?? []).filter((a) => a.provider_id === provider.id),
  }))
  const connected = groups.filter((g) => g.rows.length)
  const hasAccounts = connected.length > 0
  const s3 = providers.find((p) => p.slug === 's3_compatible')
  const options = cloudOptions(sorted, presets.data ?? [])
  const available: { provider?: Models.Provider; preset?: ProviderPreset }[] = [
    ...groups.filter((g) => !g.rows.length && g.provider.auth_type === 'oauth2'),
    ...(presets.data ?? []).map((preset) => ({
      provider:
        preset.kind === 's3' || preset.kind === 'b2'
          ? s3
          : options.find((item) => item.drive.kind === preset.kind)?.provider,
      preset,
    })),
    ...groups.filter((g) => !g.rows.length && g.provider.auth_type !== 'oauth2'),
  ]
  const columns = hasAccounts
    ? ' @4xl:grid-cols-[1fr_1.18fr_1.75fr_128px]'
    : ' @4xl:grid-cols-[1.1fr_.82fr_1.25fr_.55fr_120px]'
  return (
    <>
      {[accounts, presets].map(
        (result, i) =>
          result.isError && (
            <p key={i} role="alert" className="mb-3 text-destructive">
              Could not load {i ? 'workspace providers' : 'accounts'}.{' '}
              <button className="underline" onClick={() => void result.refetch()}>
                Retry
              </button>
            </p>
          )
      )}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2.5 text-xl font-black">
          {hasAccounts ? 'Connected providers' : 'Available providers'}
          <Count value={hasAccounts ? connected.length : available.length} />
        </h2>
        <div className="flex items-center gap-3.5">
          {!hasAccounts && (
            <span className="hidden text-muted-foreground @2xl:inline">
              Don’t see your provider?
            </span>
          )}
          <AddProvider wsId={wsId} name={name} providers={sorted} presets={presets.data ?? []} />
        </div>
      </div>
      {hasAccounts && (
        <>
          <div className="divide-y overflow-hidden rounded-[15px] border">
            <div className={cn(grid, connectedGrid, header)}>
              <span>Provider</span>
              <span>Accounts</span>
              <span>Storage used</span>
              <span>Account status</span>
            </div>
            {connected.map(({ provider, rows }) => {
              const drives = new Set(
                rows
                  .map((a) => cloudDrive(accountBrand(a, provider.slug, provider.protocol))?.name)
                  .filter(Boolean)
              )
              const statuses = [...new Set(rows.map((a) => a.status))]
              return (
                <div className={cn(grid, connectedGrid, 'min-h-[74px]')} key={provider.id}>
                  <ProviderLabel
                    provider={provider}
                    method={
                      drives.size
                        ? [...drives].join(', ')
                        : connectionProviders.get(provider.slug)?.method
                    }
                  />
                  <div className="min-w-0">
                    <strong>
                      {rows.length} account{rows.length === 1 ? '' : 's'}
                    </strong>
                    <p
                      className="truncate text-sm text-muted-foreground"
                      title={rows.map((a) => a.display_name).join(', ')}
                    >
                      {rows.map((a) => a.display_name).join(', ')}
                    </p>
                  </div>
                  <ConnectedUsage rows={rows} />
                  <div className="flex flex-wrap gap-1.5">
                    {statuses.map((status) => (
                      <StorageStatus
                        key={status}
                        status={status}
                        count={rows.filter((a) => a.status === status).length}
                      />
                    ))}
                  </div>
                  <Button
                    variant="outline"
                    className={cn(action, 'justify-self-start @4xl:justify-self-end')}
                    onClick={() =>
                      void setView({
                        view: null,
                        provider: provider.id,
                        page: null,
                        status: null,
                        q: null,
                        sort: null,
                        dir: null,
                      })
                    }
                  >
                    View accounts <ChevronRight />
                  </Button>
                </div>
              )
            })}
          </div>
          {available.length > 0 && (
            <h2 className="mt-7 mb-4 flex items-center gap-2.5 text-xl font-black">
              Available to connect <Count value={available.length} />
            </h2>
          )}
        </>
      )}
      {available.length > 0 && (
        <div className="divide-y overflow-hidden rounded-[15px] border">
          <div className={cn(grid, columns, header)}>
            <span>Provider</span>
            <span>Storage type</span>
            <span>Authentication</span>
            {!hasAccounts && <span>Status</span>}
          </div>
          {available.map(({ provider: p, preset }) => {
            const drive = cloudDrive(preset?.kind)
            const enabled = p?.is_active && !p.connect_restricted && providerGuide(p.slug)
            const info = p && connectionProviders.get(p.slug)
            const object =
              !drive &&
              (p?.protocol === 's3_compatible' || preset?.kind === 's3' || preset?.kind === 'b2')
            const smb = !drive && p?.protocol === 'smb'
            const local = !drive && p?.protocol === 'local'
            return (
              <div
                key={preset?.name ?? p?.id}
                className={cn(grid, columns, hasAccounts ? 'min-h-[66px]' : 'min-h-[76px]')}
              >
                <ProviderLabel provider={p} preset={preset} />
                <span className="text-muted-foreground">
                  {object
                    ? 'Object storage'
                    : smb
                      ? 'Network storage'
                      : local
                        ? 'Local storage'
                        : 'Cloud drive'}
                </span>
                <div>
                  {object
                    ? 'Access key and secret key'
                    : smb
                      ? 'Username and password'
                      : local
                        ? 'Local folder'
                        : (drive?.method ?? info?.method ?? '—')}
                  {p?.auth_type === 'oauth2' && (
                    <span className="text-sm text-muted-foreground"> (OAuth 2.0)</span>
                  )}
                  {drive && (
                    <p className="text-sm text-muted-foreground">
                      {drive.remote
                        ? 'S3 access keys required'
                        : 'Folder access only · No direct sign-in'}
                    </p>
                  )}
                  {(object || smb) && (
                    <p className="text-sm text-muted-foreground">
                      {preset?.endpoint
                        ? preset.endpoint + ' · ' + preset.region
                        : object
                          ? 'Bucket name and endpoint required'
                          : 'Server and share name required'}
                    </p>
                  )}
                </div>
                {!hasAccounts && (
                  <div>
                    {!enabled ? (
                      'Connection unavailable'
                    ) : drive ? (
                      'Setup required'
                    ) : (
                      <StorageStatus status="active" />
                    )}
                  </div>
                )}
                {p && enabled ? (
                  <Button
                    variant="outline"
                    className={cn(action, 'justify-self-start @4xl:justify-self-end')}
                    onClick={() => connect(p.id, preset)}
                  >
                    <Plus />
                    {drive && !drive.remote ? 'Link folder' : 'Connect'}
                  </Button>
                ) : (
                  <span className="text-sm text-muted-foreground">
                    {hasAccounts ? 'Connection unavailable' : ''}
                  </span>
                )}
              </div>
            )
          })}
        </div>
      )}
      <p className="mt-4 flex items-start gap-2 text-sm text-muted-foreground">
        <Info size={17} className="mt-0.5 shrink-0" />
        {hasAccounts
          ? 'Add a provider to make it available in '
          : 'Adding a provider makes it available in '}
        {name}. Connect an account to access its files.
      </p>
    </>
  )
}
