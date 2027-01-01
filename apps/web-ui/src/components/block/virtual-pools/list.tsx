import { formatBytes } from '@cloudrive/shared/lib'
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@cloudrive/shared/ui'
import { IconDotsVertical, IconPlus, IconSettings, IconTrash } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import type { VirtualPool } from '@/lib/api/models/virtual-pools'

import { PageLoading } from '@/components/block/common/page-status'
import { AccountIcon } from '@/components/layout/account-identity'
import { usePoolAccess } from '@/hooks/use-pool-access'
import { virtualPoolQueries } from '@/lib/api/queries/virtual-pools'

import { listHeader, primaryButton } from '../drive/shared-controls'
import { sortPoolsByName } from '../pools/pool-model'
import { poolHeading, PoolTile } from '../pools/pool-parts'
import { DeletePoolDialog } from './delete-dialog'
import { VirtualPoolDialog } from './form'
import { offlineMembers, policies, poolBytes } from './model'
import { Problem } from './problem'

const columns =
  'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 px-4 @min-[52rem]:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.8fr)_2.75rem]'

export function VirtualPoolList({ wsId, open }: { wsId: string; open: (id: string) => void }) {
  const { allowed } = usePoolAccess()
  const list = useQuery(virtualPoolQueries.list(wsId))
  const [editing, setEditing] = useState<{ pool?: VirtualPool }>()
  const [deleting, setDeleting] = useState<VirtualPool>()
  const create = (
    <Button className={primaryButton} onClick={() => setEditing({})}>
      <IconPlus /> New virtual pool
    </Button>
  )
  return (
    <section aria-labelledby="virtual-pools" className="space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id="virtual-pools" className={poolHeading}>
            Virtual pools
          </h2>
          <p className="mt-1 text-muted-foreground">
            Accounts from any provider, used as one place.
          </p>
        </div>
        {allowed && !!list.data?.length && create}
      </div>
      {list.isPending ? (
        <PageLoading label="Loading virtual pools…" size="section" />
      ) : list.isError ? (
        <Problem error={list.error} retry={() => void list.refetch()} size="section" />
      ) : list.data.length ? (
        <div className="rounded-[15px] border">
          <div
            aria-hidden
            className={`${listHeader} ${columns} rounded-t-[14px] @max-[52rem]:hidden`}
          >
            <span>Pool</span>
            <span>Upload method</span>
            <span>Accounts</span>
            <span>Stored</span>
          </div>
          <ul className="divide-y">
            {sortPoolsByName(list.data).map((pool) => (
              <Row
                key={pool.id}
                pool={pool}
                open={() => open(pool.id)}
                edit={allowed ? () => setEditing({ pool }) : undefined}
                remove={() => setDeleting(pool)}
              />
            ))}
          </ul>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-4 rounded-[15px] border p-4 sm:px-6 sm:py-5">
          <PoolTile />
          <div className="min-w-0 flex-1 basis-56">
            <h3 className="text-[15px] font-extrabold">No virtual pools yet</h3>
            <p className="mt-1 text-muted-foreground">
              {allowed
                ? 'Create one to upload to several accounts through one folder tree.'
                : 'An organization owner or admin can create one.'}
            </p>
          </div>
          {allowed && create}
        </div>
      )}
      {editing && (
        <VirtualPoolDialog
          wsId={wsId}
          pool={editing.pool}
          close={() => setEditing(undefined)}
          saved={editing.pool ? undefined : (pool) => open(pool.id)}
        />
      )}
      <DeletePoolDialog wsId={wsId} pool={deleting} close={() => setDeleting(undefined)} />
    </section>
  )
}

function Row({
  pool,
  open,
  edit,
  remove,
}: {
  pool: VirtualPool
  open: () => void
  edit?: () => void
  remove: () => void
}) {
  const offline = offlineMembers(pool)
  const shown = pool.members.slice(0, 5)
  const accounts = `${pool.members.length} ${pool.members.length === 1 ? 'account' : 'accounts'}`
  const policy = policies[pool.policy].label
  const stored = formatBytes(poolBytes(pool))
  return (
    <li
      data-virtual-pool={pool.id}
      className={columns + ' min-h-[68px] py-2.5 last:rounded-b-[14px] hover:bg-primary/5'}
    >
      <button
        type="button"
        onClick={open}
        aria-label={`Open ${pool.name}`}
        className="flex min-h-11 min-w-0 cursor-pointer items-center gap-3 rounded text-left hover:text-primary focus-visible:ring-2"
      >
        <PoolTile />
        <span className="min-w-0">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate text-[15px] font-extrabold" title={pool.name}>
              {pool.name}
            </span>
            {offline > 0 && (
              <Badge appearance="light" variant="warning" size="sm" className="shrink-0">
                {offline} offline
              </Badge>
            )}
          </span>
          <span className="block text-[13px] text-muted-foreground tabular-nums @min-[52rem]:hidden">
            {policy} · {accounts} · {stored} stored
          </span>
        </span>
      </button>
      <span className="text-muted-foreground @max-[52rem]:hidden">{policy}</span>
      <span
        className="flex items-center gap-1.5 text-muted-foreground @max-[52rem]:hidden"
        title={accounts}
      >
        {shown.map((m) => (
          <AccountIcon key={m.account_id} slug={m.provider} />
        ))}
        {pool.members.length > shown.length && `+${pool.members.length - shown.length}`}
      </span>
      <span className="font-bold tabular-nums @max-[52rem]:hidden">{stored}</span>
      {edit && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-9 justify-self-end max-md:size-11 pointer-coarse:size-11"
              aria-label={`Actions for ${pool.name}`}
            >
              <IconDotsVertical />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={edit}>
              <IconSettings className="size-4" /> Settings
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onSelect={remove}>
              <IconTrash className="size-4" /> Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </li>
  )
}
