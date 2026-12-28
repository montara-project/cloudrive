import { cn, hrefToLocation } from '@cloudrive/shared/lib'
import {
  SidebarGroup,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  useSidebar,
} from '@cloudrive/shared/ui'
import { IconDatabase, IconStack2 } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { Link, useLocation } from '@tanstack/react-router'
import { ChevronRight } from 'lucide-react'
import { useQueryState } from 'nuqs'
import { useState } from 'react'

import type { Pool } from '@/lib/api/models/pools'

import { poolViewHref, sortPoolsByName } from '@/components/block/pools/pool-model'
import { isDenied } from '@/components/block/pools/pool-parts'
import { virtualPoolHref } from '@/components/block/virtual-pools/model'
import { usePoolAccess } from '@/hooks/use-pool-access'
import { poolQueries } from '@/lib/api/queries/pools'
import { virtualPoolQueries } from '@/lib/api/queries/virtual-pools'

function readOpen(key: string) {
  try {
    return localStorage.getItem(key) !== '0'
  } catch {
    return true
  }
}

function saveOpen(key: string, open: boolean) {
  try {
    localStorage.setItem(key, open ? '1' : '0')
  } catch {
    /* Ignore storage errors. */
  }
}

const healthDot: Record<Pool['health'], string> = {
  healthy: 'bg-emerald-500',
  degraded: 'bg-amber-500',
  unavailable: 'bg-destructive',
  unchecked: 'bg-muted-foreground/50',
}

export default function NavPools() {
  const { userId, orgId, wsId, allowed } = usePoolAccess()
  if (!allowed) return null
  return (
    <VirtualDrives key={`${userId}:${orgId}:${wsId}`} userId={userId} orgId={orgId} wsId={wsId} />
  )
}

function VirtualDrives({ userId, orgId, wsId }: { userId: string; orgId: string; wsId: string }) {
  const storageKey = `cloudrive.pools.sidebar.${userId}.${orgId}.${wsId}`
  const [open, setOpen] = useState(() => readOpen(storageKey))
  const { setOpenMobile } = useSidebar()
  const pathname = useLocation().pathname.replace(/\/$/, '')
  const [selectedPool] = useQueryState('pool')
  const [selectedVirtual] = useQueryState('vpool')
  const virtual = useQuery(virtualPoolQueries.list(wsId))
  const list = useQuery({
    ...poolQueries.list(wsId),
    refetchOnWindowFocus: false,
  })

  if (isDenied(list.error)) return null
  const pools = list.data ? sortPoolsByName(list.data) : []
  const virtualPools = virtual.isError ? [] : sortPoolsByName(virtual.data ?? [])

  const toggle = () => {
    const next = !open
    setOpen(next)
    saveOpen(storageKey, next)
  }

  return (
    <SidebarGroup aria-label="Virtual Drives" className="border-t px-2 py-2">
      <div className="flex flex-wrap items-center justify-between px-1">
        <button
          type="button"
          aria-expanded={open}
          onClick={toggle}
          className="flex h-7 items-center gap-1 text-xs font-semibold tracking-wider text-muted-foreground uppercase"
        >
          <ChevronRight className={cn('size-3.5 transition-transform', open && 'rotate-90')} />
          Virtual Drives
        </button>
        <Link
          {...hrefToLocation(`/pools?${new URLSearchParams({ org: orgId, ws: wsId })}`)}
          onClick={() => setOpenMobile(false)}
          className="text-xs font-medium text-primary hover:underline"
        >
          All
        </Link>
      </div>
      {open && (
        <SidebarMenu className="mt-1 gap-0.5">
          {virtualPools.map((pool) => {
            const active = pathname === '/pools' && selectedVirtual === pool.id
            return (
              <SidebarMenuItem key={pool.id} data-sidebar-virtual-pool={pool.id}>
                <SidebarMenuButton
                  asChild
                  isActive={active}
                  tooltip={pool.name}
                  className="h-8 gap-2 rounded-md px-2 text-sm data-active:bg-primary/10! data-active:text-primary!"
                >
                  <Link
                    {...hrefToLocation(virtualPoolHref(pool.id, orgId, wsId))}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => setOpenMobile(false)}
                  >
                    <IconStack2 className="size-4 shrink-0" />
                    <span className="min-w-0 flex-1 truncate">{pool.name}</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            )
          })}
          {virtual.isError && (
            <li className="px-2 py-1 text-xs text-muted-foreground">
              Could not load virtual pools.
            </li>
          )}
          {list.isPending ? (
            <SidebarMenuItem>
              <SidebarMenuSkeleton showIcon className="h-8" />
            </SidebarMenuItem>
          ) : list.isError ? (
            <li className="px-2 py-1 text-xs text-muted-foreground">
              Could not load virtual drives.
            </li>
          ) : pools.length === 0 && virtualPools.length > 0 ? null : pools.length === 0 ? (
            <li className="px-2 py-1 text-xs text-muted-foreground">
              <Link
                {...hrefToLocation(`/pools?${new URLSearchParams({ org: orgId, ws: wsId })}`)}
                onClick={() => setOpenMobile(false)}
                className="text-primary hover:underline"
              >
                Open Storage Pools
              </Link>
            </li>
          ) : (
            pools.map((pool) => {
              const active = pathname === '/pools' && !selectedVirtual && selectedPool === pool.id
              return (
                <SidebarMenuItem key={pool.id} data-sidebar-pool={pool.id}>
                  <SidebarMenuButton
                    asChild
                    isActive={active}
                    tooltip={pool.name}
                    className="h-8 gap-2 rounded-md px-2 text-sm data-active:bg-primary/10! data-active:text-primary!"
                  >
                    <Link
                      {...hrefToLocation(poolViewHref(pool.id, { orgId, wsId, view: 'files' }))}
                      aria-current={active ? 'page' : undefined}
                      onClick={() => setOpenMobile(false)}
                    >
                      <IconDatabase className="size-4 shrink-0" />
                      <span className="min-w-0 flex-1 truncate">{pool.name}</span>
                      <span
                        aria-hidden
                        className={cn('size-1.5 shrink-0 rounded-full', healthDot[pool.health])}
                      />
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              )
            })
          )}
        </SidebarMenu>
      )}
    </SidebarGroup>
  )
}
