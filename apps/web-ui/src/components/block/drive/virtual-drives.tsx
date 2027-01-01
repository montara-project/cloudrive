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
import {
  IconChevronDown,
  IconDatabase,
  IconEye,
  IconEyeOff,
  IconSettings,
  IconStack2,
} from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState, type ReactNode } from 'react'

import type { CategoryEntry } from '@/lib/api/services/types/s3'

import { usePoolAccess } from '@/hooks/use-pool-access'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { cleanupQueries } from '@/lib/api/queries/manager-cleanup'
import { poolQueries } from '@/lib/api/queries/pools'
import { virtualPoolQueries } from '@/lib/api/queries/virtual-pools'

import { matchesContents, poolLabels, poolViewHref, sortPoolsByName } from '../pools/pool-model'
import { HealthBadge, isDenied, PoolIcon, poolOutline, PoolTile, Status } from '../pools/pool-parts'
import { offlineMembers, poolBytes, virtualPoolHref } from '../virtual-pools/model'

export function useVirtualDrives(enabled = true) {
  const { wsId, allowed } = usePoolAccess()
  const query = useQuery({ ...poolQueries.list(wsId), enabled: enabled && allowed })
  const visible = enabled && allowed && !isDenied(query.error)
  return { query, visible, pools: visible && query.data ? sortPoolsByName(query.data) : [] }
}
type VirtualDrives = ReturnType<typeof useVirtualDrives>

const collapseKey = 'drive:virtual-drives-collapsed'
const previewLimit = 6

export function VirtualDrivesSection({
  drives: { query, visible, pools },
  originals,
  revealed,
  toggleOriginals,
}: {
  drives: VirtualDrives
  originals: number
  revealed: boolean
  toggleOriginals: () => void
}) {
  const { orgId, wsId } = useWorkspaceContext()
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(collapseKey) === 'true'
    } catch {
      return false
    }
  })
  const [showAll, setShowAll] = useState(false)
  const toggleCollapsed = () => {
    setCollapsed(!collapsed)
    try {
      localStorage.setItem(collapseKey, String(!collapsed))
    } catch {
      // Keep the toggle usable when storage is blocked.
    }
  }
  const counts = useQuery({ ...cleanupQueries.pools(wsId), enabled: pools.length > 0 })
  const labels = poolLabels(pools)
  // Every member may read cross-provider pools. Shared pools stay limited to `visible`.
  const virtual = useQuery(virtualPoolQueries.list(wsId))
  const virtualPools = virtual.isError ? [] : sortPoolsByName(virtual.data ?? [])
  const failed = [visible && query.isError && query, virtual.isError && virtual].filter(
    (list) => !!list
  )
  if (!pools.length && !virtualPools.length && !failed.length) return null
  const cards = [
    ...virtualPools.map((pool) => {
      const bytes = poolBytes(pool)
      if (!bytes) return null
      const offline = offlineMembers(pool)
      return (
        <DriveCard
          key={'virtual-' + pool.id}
          id={pool.id}
          href={virtualPoolHref(pool.id, orgId, wsId)}
          icon={<PoolTile />}
          name={pool.name}
          accounts={pool.members.length}
          detail={formatBytes(bytes)}
          status={offline > 0 && <Status ready={false} label={`${offline} offline`} />}
        />
      )
    }),
    ...pools.map((pool) => {
      const value = counts.isError ? null : counts.data?.[pool.id]
      if (matchesContents(value, 'Empty')) return null
      const items = value && value.files + value.folders
      return (
        <DriveCard
          key={pool.id}
          id={pool.id}
          href={poolViewHref(pool.id, { orgId, wsId })}
          icon={<PoolIcon />}
          name={labels.get(pool.id)}
          accounts={pool.members.length}
          detail={
            items
              ? `${items} ${items === 1 ? 'item' : 'items'}`
              : counts.isFetching
                ? 'Counting…'
                : 'Count unavailable'
          }
          status={pool.health !== 'healthy' && <HealthBadge health={pool.health} />}
        />
      )
    }),
  ].filter(Boolean)
  const empty = pools.length + virtualPools.length - cards.length
  return (
    <section
      aria-label="Virtual Drives"
      className="@container shrink-0 rounded-[15px] border px-2 py-1 @2xl/toolbar:px-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-1">
        <h2>
          <Button
            variant="ghost"
            size="sm"
            className="gap-1 px-1 text-[13px] font-extrabold @md:text-sm max-md:h-11"
            aria-expanded={!collapsed}
            onClick={toggleCollapsed}
          >
            <IconChevronDown aria-hidden className={collapsed ? 'size-4 -rotate-90' : 'size-4'} />
            Virtual Drives ({cards.length})
          </Button>
        </h2>
        <div className="flex items-center @md:gap-1">
          {originals > 0 && (
            <button
              type="button"
              aria-expanded={revealed}
              aria-label={`${revealed ? 'Hide' : 'Show'} originals (${originals})`}
              title="Original folders and shortcuts in the loaded items"
              className="flex min-h-8 items-center gap-1 rounded-lg px-1 text-xs @md:px-2 @md:text-[13px] font-bold text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 max-md:min-h-11 aria-expanded:bg-primary/10 aria-expanded:text-primary"
              onClick={toggleOriginals}
            >
              {revealed ? (
                <IconEyeOff aria-hidden className="hidden size-4 @md:block" />
              ) : (
                <IconEye aria-hidden className="hidden size-4 @md:block" />
              )}
              {revealed ? 'Hide' : 'Show'} originals
              <span className="rounded-full bg-muted px-1.5 text-xs tabular-nums text-foreground">
                {originals}
              </span>
            </button>
          )}
          <Link
            {...hrefToLocation(`/pools?${new URLSearchParams({ org: orgId, ws: wsId })}`)}
            className="flex min-h-8 items-center gap-1 rounded-lg px-1 text-xs @md:px-2 @md:text-[13px] font-bold text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 max-md:min-h-11"
          >
            <IconSettings aria-hidden className="hidden size-4 @md:block" />
            Manage
          </Link>
        </div>
      </div>
      {failed.length > 0 && (
        <div role="alert" className="flex flex-wrap items-center gap-2 pb-2 text-sm">
          Could not load {pools.length || virtualPools.length ? 'all virtual' : 'virtual'} drives.
          <Button
            variant="outline"
            className={poolOutline}
            disabled={failed.some((list) => list.isFetching)}
            onClick={() => failed.forEach((list) => void list.refetch())}
          >
            Retry
          </Button>
        </div>
      )}
      {!collapsed && (
        <>
          {cards.length > 0 && (
            <ul className="grid grid-cols-1 gap-2 py-1.5 @min-[20rem]:grid-cols-2 @2xl:grid-cols-3 @6xl:grid-cols-4">
              {showAll ? cards : cards.slice(0, previewLimit)}
            </ul>
          )}
          {(cards.length > previewLimit || empty > 0) && (
            <div className="flex flex-wrap items-center justify-between gap-1 px-1 text-xs text-muted-foreground">
              {empty > 0 && (
                <span className="py-1">
                  {empty} empty {empty === 1 ? 'drive' : 'drives'} hidden
                </span>
              )}
              {cards.length > previewLimit && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="ml-auto max-md:h-11"
                  aria-expanded={showAll}
                  onClick={() => setShowAll(!showAll)}
                >
                  {showAll ? 'Show less' : `Show all (${cards.length})`}
                </Button>
              )}
            </div>
          )}
        </>
      )}
    </section>
  )
}

function DriveCard({
  id,
  href,
  icon,
  name,
  accounts,
  detail,
  status,
}: {
  id: string
  href: string
  icon: ReactNode
  name?: string
  accounts: number
  detail: string
  status: ReactNode
}) {
  return (
    <li data-virtual-drive={id} className="min-w-0">
      <Link
        {...hrefToLocation(href)}
        className="flex h-full min-h-14 items-center gap-2 rounded-xl border px-2 py-1.5 transition-colors hover:border-primary/40 hover:bg-primary/5 focus-visible:ring-2 focus-visible:ring-inset"
      >
        <span className="hidden @lg:block">{icon}</span>
        <span className="min-w-0 flex-1">
          <span title={name} className="block truncate text-sm leading-5 font-extrabold">
            {name}
          </span>
          <span className="block text-xs text-muted-foreground tabular-nums">
            {accounts} {accounts === 1 ? 'account' : 'accounts'} · {detail}
          </span>
          {status}
        </span>
      </Link>
    </li>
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
