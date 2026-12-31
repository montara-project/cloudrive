import { formatBytes } from '@cloudrive/shared/lib'
import {
  Badge,
  BusyLabel,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@cloudrive/shared/ui'
import {
  IconDotsVertical,
  IconPlus,
  IconSettings,
  IconStack2,
  IconTrash,
} from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import type { VirtualPool } from '@/lib/api/models/virtual-pools'

import { AccountIcon } from '@/components/layout/account-identity'
import { usePoolAccess } from '@/hooks/use-pool-access'
import { virtualPoolQueries } from '@/lib/api/queries/virtual-pools'

import { primaryButton } from '../drive/shared-controls'
import { sortPoolsByName } from '../pools/pool-model'
import { DeletePoolDialog } from './delete-dialog'
import { VirtualPoolDialog } from './form'
import { offlineMembers, policies, poolBytes } from './model'
import { Problem } from './problem'

export function VirtualPoolList({ wsId, open }: { wsId: string; open: (id: string) => void }) {
  const { allowed } = usePoolAccess()
  const list = useQuery(virtualPoolQueries.list(wsId))
  const [editing, setEditing] = useState<{ pool?: VirtualPool }>()
  const [deleting, setDeleting] = useState<VirtualPool>()
  return (
    <section aria-labelledby="virtual-pools" className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 id="virtual-pools" className="text-base font-semibold">
            Virtual pools
          </h2>
          <p className="text-xs text-muted-foreground">
            Accounts from any provider, used as one place.
          </p>
        </div>
        {allowed && (
          <Button className={primaryButton} onClick={() => setEditing({})}>
            <IconPlus /> New virtual pool
          </Button>
        )}
      </div>
      {list.isPending ? (
        <BusyLabel>Loading virtual pools…</BusyLabel>
      ) : list.isError ? (
        <Problem error={list.error} retry={() => void list.refetch()} />
      ) : list.data.length ? (
        <ul className="divide-y overflow-hidden rounded-[14px] border border-border bg-card">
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
      ) : (
        <p className="rounded-[14px] border border-border p-4 text-muted-foreground">
          {allowed
            ? 'No virtual pools yet. Create one to upload to several accounts through one folder tree.'
            : 'No virtual pools yet. An organization owner or admin can create one.'}
        </p>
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
  return (
    <li
      data-virtual-pool={pool.id}
      className="flex min-h-[46px] items-center gap-3 px-3 py-1.5 transition-colors focus-within:bg-muted/40 hover:bg-muted/40"
    >
      <IconStack2 className="size-4 shrink-0 text-primary" />
      <button
        type="button"
        onClick={open}
        aria-label={`Open ${pool.name}`}
        className="grid min-h-8 min-w-0 flex-1 cursor-pointer items-center gap-x-3 text-left focus-visible:ring-2 pointer-coarse:min-h-11 @2xl:grid-cols-[minmax(0,1fr)_9rem_11rem]"
      >
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate font-medium" title={pool.name}>
            {pool.name}
          </span>
          {offline > 0 && (
            <Badge appearance="light" variant="warning" size="sm">
              {offline} offline
            </Badge>
          )}
        </span>
        <span className="text-xs text-muted-foreground">{policies[pool.policy].label}</span>
        <span className="text-xs text-muted-foreground tabular-nums @2xl:text-right">
          {formatBytes(poolBytes(pool))} stored
        </span>
      </button>
      <span
        className="hidden shrink-0 items-center gap-1 text-xs text-muted-foreground @md:flex"
        title={`${pool.members.length} ${pool.members.length === 1 ? 'account' : 'accounts'}`}
      >
        {shown.map((m) => (
          <AccountIcon key={m.account_id} slug={m.provider} />
        ))}
        {pool.members.length > shown.length && `+${pool.members.length - shown.length}`}
      </span>
      {edit && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-7 pointer-coarse:size-11"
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
