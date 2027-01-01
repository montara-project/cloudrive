import { cn, formatBytes } from '@cloudrive/shared/lib'
import {
  Button,
  BusyLabel,
  Checkbox,
  Label,
  LoadingRows,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@cloudrive/shared/ui'
import { useDroppable } from '@dnd-kit/core'
import { IconArrowUp, IconRefresh } from '@tabler/icons-react'

import type { CapacityAccount } from '@/lib/api/dtos/manager-capacity'
import type { TransferNode } from '@/lib/api/dtos/transfer-center'

import { PageEmpty } from '@/components/block/common/page-status'

import type { PaneRows } from './use-pane-rows'
import type { TransferAccount } from './use-transfer-accounts'

import { ProviderLogo } from '../manager-account'
import { MAX_ITEMS, nodeKey, type Location, type Picked, type Side } from './model'
import { type DropData, PaneRow } from './pane-row'
import { Problem } from './parts'
import { selectable } from './totals'

export function Pane({
  side,
  capacity,
  title,
  accounts,
  location,
  navigate,
  view,
  select,
  comparison,
  differences,
  dragFrom,
  pickable = true,
}: {
  side: Side
  capacity?: CapacityAccount
  title: string
  accounts: TransferAccount[]
  location: Location
  navigate: (location: Location) => void
  view: PaneRows
  select: (nodes: Picked[]) => void
  comparison: boolean
  differences: boolean
  dragFrom?: Side
  pickable?: boolean
}) {
  const { account, trail } = location
  const current = accounts.find((a) => a.id === account)
  const { listing, rows, selected } = view
  const usable = selectable(rows)
  const keys = new Set(selected.map(nodeKey))
  const full = selected.length >= usable.length
  const { setNodeRef, isOver } = useDroppable({
    id: `pane:${side}`,
    disabled: !account,
    data: { side } satisfies DropData,
  })
  const over = isOver && !!dragFrom && dragFrom !== side
  const go = (trail: Location['trail']) => {
    navigate({ account, trail })
  }
  const toggle = (node: TransferNode) =>
    select(
      keys.has(nodeKey(node))
        ? selected.filter((s) => nodeKey(s) !== nodeKey(node))
        : [...selected, node]
    )
  const loading = !!account && !comparison && listing.isPending
  return (
    <section
      aria-label={title}
      data-pane={side}
      className="flex min-w-0 flex-col rounded-2xl border bg-background"
    >
      <div className="border-b">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
          <Select value={account} onValueChange={(id) => navigate({ account: id, trail: [] })}>
            <SelectTrigger
              aria-label={title + ' account'}
              className="h-auto min-w-0 max-w-full flex-1 justify-start border-0 px-0 text-left shadow-none [&>span]:min-w-0"
            >
              <SelectValue placeholder="Select an account or pool" />
            </SelectTrigger>
            <SelectContent>
              {accounts.map((a) => (
                <SelectItem key={a.id} value={a.id} textValue={a.name}>
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl border">
                      <ProviderLogo slug={a.slug} />
                    </span>
                    <span className="min-w-0">
                      <strong className="block truncate text-base">{a.name}</strong>
                      <span className="block truncate text-[13px] text-muted-foreground">
                        {a.email ?? a.provider}
                      </span>
                    </span>
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {capacity && (
            <div
              className={
                'w-40 max-sm:w-28 text-right text-[13px] font-bold ' +
                (capacity.available_bytes === 0 ? 'text-red-600' : 'text-muted-foreground')
              }
            >
              {capacity.available_bytes === 0
                ? 'Uploads blocked'
                : capacity.available_bytes === null
                  ? 'Space unknown'
                  : formatBytes(capacity.available_bytes) + ' available'}
              {capacity.used_percent !== null && (
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                  <div
                    className={
                      capacity.available_bytes === 0 ? 'h-full bg-red-500' : 'h-full bg-blue-500'
                    }
                    style={{ width: Math.min(100, capacity.used_percent) + '%' }}
                  />
                </div>
              )}
            </div>
          )}
        </div>
        {account && (
          <div className="flex min-h-12 items-center gap-1 px-3">
            <Button
              size="sm"
              variant="ghost"
              aria-label="Up one level"
              disabled={!trail.length}
              onClick={() => go(trail.slice(0, -1))}
            >
              <IconArrowUp />
            </Button>
            <nav
              aria-label={`${title} path`}
              className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1 text-sm"
            >
              {[
                { id: '', key: '', name: current?.slug === 'google_drive' ? 'My Drive' : 'Root' },
                ...trail,
              ].map((crumb, i) => (
                <span key={`${i}:${crumb.id || crumb.key}`} className="flex min-w-0 items-center">
                  {i > 0 && <span className="me-1 text-muted-foreground">/</span>}
                  <button
                    type="button"
                    title={crumb.name}
                    disabled={i === trail.length}
                    aria-current={i === trail.length ? 'location' : undefined}
                    onClick={() => go(trail.slice(0, i))}
                    className="max-w-40 truncate rounded px-1 py-0.5 enabled:text-muted-foreground enabled:hover:bg-accent disabled:font-medium"
                  >
                    {crumb.name}
                  </button>
                </span>
              ))}
            </nav>
            {!comparison && (
              <Button
                size="sm"
                variant="ghost"
                aria-label="Refresh folder"
                disabled={listing.isFetching}
                onClick={() => void listing.refetch()}
              >
                <IconRefresh className={listing.isFetching ? 'motion-safe:animate-spin' : ''} />
              </Button>
            )}
          </div>
        )}
      </div>
      {pickable && usable.length > 0 && (
        <Label className="flex min-h-10 items-center gap-3 border-b bg-muted/40 px-4 py-1.5 text-[13px] font-semibold text-muted-foreground">
          <Checkbox
            className="size-4 rounded"
            aria-label={
              usable.length === MAX_ITEMS
                ? `Select the first ${MAX_ITEMS} shown in ${title}`
                : `Select everything shown in ${title}`
            }
            checked={full ? true : selected.length ? 'indeterminate' : false}
            onCheckedChange={(on) => select(on === true ? usable : [])}
          />
          {selected.length
            ? `${selected.length} selected${selected.length >= MAX_ITEMS ? ' · Batch limit reached' : ''}`
            : usable.length === MAX_ITEMS
              ? `Select the first ${MAX_ITEMS} shown`
              : 'Name'}
          <span className="ml-auto">Size</span>
        </Label>
      )}
      <div
        ref={setNodeRef}
        aria-busy={listing.isFetching}
        className={cn(
          'max-h-[45dvh] min-h-36 overflow-y-auto overscroll-contain rounded-b-xl text-sm lg:max-h-[52dvh]',
          over && 'ring-2 ring-primary ring-inset'
        )}
      >
        {!account ? (
          <PageEmpty message="Select an account or pool to see its files." size="section" />
        ) : loading ? (
          <LoadingRows label="Loading folder…" className="px-3 py-2" />
        ) : !comparison && listing.isError && !listing.data ? (
          <Problem error={listing.error} retry={() => void listing.refetch()} />
        ) : (
          <>
            {rows.length ? (
              <ul className="divide-y">
                {rows.map(({ node, status }) => (
                  <PaneRow
                    key={nodeKey(node)}
                    side={side}
                    dragFrom={dragFrom}
                    node={node}
                    group={keys.has(nodeKey(node)) ? selected : [node]}
                    status={status}
                    pickable={pickable}
                    limitReached={selected.length >= MAX_ITEMS}
                    checked={keys.has(nodeKey(node))}
                    toggle={() => toggle(node)}
                    open={() => go([...trail, node])}
                  />
                ))}
              </ul>
            ) : (
              <PageEmpty
                message={
                  comparison && differences ? 'No differences here.' : 'This folder is empty.'
                }
                size="section"
              />
            )}
            {!comparison && listing.isError && (
              <Problem error={listing.error} retry={() => void listing.fetchNextPage()} />
            )}
            {view.more && (
              <Button
                variant="ghost"
                className="w-full"
                disabled={listing.isFetchingNextPage}
                onClick={view.showMore}
              >
                {listing.isFetchingNextPage ? <BusyLabel>Loading…</BusyLabel> : 'Show more'}
              </Button>
            )}
          </>
        )}
      </div>
      <div className="mt-auto flex flex-wrap justify-between gap-2 border-t px-4 py-3 text-[13px] text-muted-foreground">
        <span>
          {rows.length}
          {view.more ? '+' : ''} items
        </span>
        {capacity?.used_bytes != null && (
          <span>
            {formatBytes(capacity.used_bytes)}
            {capacity.total_bytes !== null ? ' of ' + formatBytes(capacity.total_bytes) : ''} used
          </span>
        )}
      </div>
    </section>
  )
}
