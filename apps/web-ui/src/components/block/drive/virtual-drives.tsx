import { formatBytes, hrefToLocation } from '@cloudrive/shared/lib'
import {
  Badge,
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@cloudrive/shared/ui'
import { IconDatabase, IconEye, IconEyeOff, IconSettings, IconStack2 } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'

import type { CategoryEntry } from '@/lib/api/services/types/s3'

import { usePoolAccess } from '@/hooks/use-pool-access'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { poolQueries } from '@/lib/api/queries/pools'
import { virtualPoolQueries } from '@/lib/api/queries/virtual-pools'

import { poolLabels, poolViewHref, sortPoolsByName } from '../pools/pool-model'
import { HealthBadge, isDenied } from '../pools/pool-parts'
import { offlineMembers, poolBytes, virtualPoolHref } from '../virtual-pools/model'

export function useVirtualDrives(enabled = true) {
  const { wsId, allowed } = usePoolAccess()
  const query = useQuery({ ...poolQueries.list(wsId), enabled: enabled && allowed })
  const visible = enabled && allowed && !isDenied(query.error)
  return { query, visible, pools: visible && query.data ? sortPoolsByName(query.data) : [] }
}
type VirtualDrives = ReturnType<typeof useVirtualDrives>

export function VirtualDrivesSection({
  drives: { query, visible, pools },
  shortcuts,
  originals,
  revealed,
  toggleOriginals,
}: {
  drives: VirtualDrives
  shortcuts: ReadonlyMap<string, number>
  originals: number
  revealed: boolean
  toggleOriginals: () => void
}) {
  const { orgId, wsId } = useWorkspaceContext()
  const labels = poolLabels(pools)
  // Every member may read cross-provider pools. Shared pools stay limited to `visible`.
  const virtual = useQuery(virtualPoolQueries.list(wsId))
  const virtualPools = virtual.isError ? [] : sortPoolsByName(virtual.data ?? [])
  const failed = [visible && query.isError && query, virtual.isError && virtual].filter(
    (list) => !!list
  )
  if (!pools.length && !virtualPools.length && !failed.length) return null
  return (
    <section aria-label="Virtual Drives" className="border-b pt-1 pb-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pb-2">
        <h2 className="text-sm font-semibold">Virtual Drives</h2>
        <div className="flex items-center gap-1 @md:border-l @md:pl-3">
          {originals > 0 && (
            <button
              type="button"
              aria-expanded={revealed}
              aria-label={`${revealed ? 'Hide' : 'Show'} originals (${originals})`}
              title="Original folders and shortcuts in the loaded items"
              className="flex min-h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 aria-expanded:bg-primary/10 aria-expanded:text-primary"
              onClick={toggleOriginals}
            >
              {revealed ? (
                <IconEyeOff aria-hidden className="size-4" />
              ) : (
                <IconEye aria-hidden className="size-4" />
              )}
              {revealed ? 'Hide' : 'Show'} originals
              <span className="rounded-full bg-muted px-1.5 text-xs tabular-nums text-foreground">
                {originals}
              </span>
            </button>
          )}
          <Link
            {...hrefToLocation(`/pools?${new URLSearchParams({ org: orgId, ws: wsId })}`)}
            className="flex min-h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2"
          >
            <IconSettings aria-hidden className="size-4" />
            Manage
          </Link>
        </div>
      </div>
      {failed.length > 0 && (
        <div role="alert" className="flex flex-wrap items-center gap-2 px-1 pb-2 text-sm">
          Could not load {pools.length || virtualPools.length ? 'all virtual' : 'virtual'} drives.
          <Button
            size="sm"
            variant="outline"
            disabled={failed.some((list) => list.isFetching)}
            onClick={() => failed.forEach((list) => void list.refetch())}
          >
            Retry
          </Button>
        </div>
      )}
      <ul className="grid max-h-56 grid-cols-[repeat(auto-fill,minmax(min(18rem,100%),1fr))] gap-2 overflow-y-auto">
        {virtualPools.map((pool) => {
          const offline = offlineMembers(pool)
          return (
            <li key={pool.id} data-virtual-drive={pool.id} className="min-w-0">
              <Link
                {...hrefToLocation(virtualPoolHref(pool.id, orgId, wsId))}
                className="flex min-h-11 items-center gap-2 rounded-lg border px-3 py-2 hover:bg-primary/5 focus-visible:ring-2"
              >
                <IconStack2 aria-hidden className="size-5 shrink-0 text-primary" />
                <span className="min-w-0 flex-1">
                  <span title={pool.name} className="block truncate font-medium">
                    {pool.name}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {pool.members.length} {pool.members.length === 1 ? 'account' : 'accounts'} ·{' '}
                    {formatBytes(poolBytes(pool))} stored
                  </span>
                </span>
                {offline > 0 && (
                  <Badge appearance="light" variant="warning" size="md">
                    {offline} offline
                  </Badge>
                )}
              </Link>
            </li>
          )
        })}
        {pools.map((pool) => (
          <li key={pool.id} data-virtual-drive={pool.id} className="min-w-0">
            <Link
              {...hrefToLocation(poolViewHref(pool.id, { orgId, wsId }))}
              className="flex min-h-11 items-center gap-2 rounded-lg border px-3 py-2 hover:bg-primary/5 focus-visible:ring-2"
            >
              <IconDatabase aria-hidden className="size-5 shrink-0 text-primary" />
              <span className="min-w-0 flex-1">
                <span title={labels.get(pool.id)} className="block truncate font-medium">
                  {labels.get(pool.id)}
                </span>
                {!!shortcuts.get(pool.id) && (
                  <span className="block text-xs text-muted-foreground">
                    {shortcuts.get(pool.id)}{' '}
                    {shortcuts.get(pool.id) === 1 ? 'shortcut' : 'shortcuts'}
                  </span>
                )}
              </span>
              <HealthBadge health={pool.health} />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function PoolFilter({
  drives: { query, visible, pools },
  value,
  change,
}: {
  drives: VirtualDrives
  value?: string
  change: (id: string | null) => void
}) {
  const labels = poolLabels(pools)
  if (!visible) return null
  return (
    <Select
      disabled={!pools.length && !value}
      value={value ?? 'all'}
      onValueChange={(id) => change(id === 'all' ? null : id)}
    >
      <SelectTrigger
        aria-label="Storage pool"
        className="col-span-full h-[38px] min-w-0 gap-2 rounded-[10px] border-border text-sm font-bold shadow-none @min-[32rem]:col-span-1 @min-[46rem]:w-fit @min-[46rem]:max-w-56 max-md:h-11"
      >
        <IconStack2 className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 truncate">
          <SelectValue />
        </span>
      </SelectTrigger>
      <SelectContent className="max-w-[min(26rem,90vw)]">
        <SelectItem value="all">All pools</SelectItem>
        {value && !pools.some((pool) => pool.id === value) && (
          <SelectItem value={value}>
            {query.isPending ? 'Loading…' : 'Virtual drive unavailable'}
          </SelectItem>
        )}
        {pools.map((pool) => (
          <SelectItem key={pool.id} value={pool.id}>
            <span className="wrap-anywhere">{labels.get(pool.id)}</span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export function PoolBadges({ file }: { file: CategoryEntry }) {
  const { orgId, wsId } = useWorkspaceContext()
  if (!file.pools?.length) return null
  return (
    <ul aria-label={'Virtual drives containing ' + file.name} className="mt-1 flex flex-wrap gap-1">
      {file.pools.map(({ id, name }) => (
        <li key={id} className="min-w-0 max-w-full">
          <Badge asChild appearance="light" variant="secondary" size="md" className="max-w-full">
            <Link
              {...hrefToLocation(poolViewHref(id, { orgId, wsId }))}
              title={name}
              aria-label={'Open virtual drive ' + name}
              className="hover:underline focus-visible:ring-2"
            >
              <IconDatabase aria-hidden className="size-3.5 shrink-0" />
              <span className="truncate">{name}</span>
            </Link>
          </Badge>
        </li>
      ))}
    </ul>
  )
}
