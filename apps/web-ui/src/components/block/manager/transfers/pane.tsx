import { cn } from '@cloudrive/shared/lib'
import {
  Button,
  BusyLabel,
  Checkbox,
  LoadingRows,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@cloudrive/shared/ui'
import { useDroppable } from '@dnd-kit/core'
import { IconArrowUp, IconRefresh } from '@tabler/icons-react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useState } from 'react'

import type { CompareEntry, TransferNode } from '@/lib/api/dtos/transfer-center'

import { AccountIdentity } from '@/components/layout/account-identity'
import { transferQueries } from '@/lib/api/queries/transfer-center'

import type { TransferAccount } from './use-transfer-accounts'

import { compareRows, folderRef, nodeKey, type Location, type Picked, type Side } from './model'
import { type DropData, PaneRow } from './pane-row'
import { Problem } from './parts'

const PAGE = 200

export function Pane({
  wsId,
  side,
  title,
  accounts,
  location,
  navigate,
  selected,
  select,
  comparison,
  differences,
  dragFrom,
  actions,
  pickable = true,
}: {
  wsId: string
  side: Side
  title: string
  accounts: TransferAccount[]
  location: Location
  navigate: (location: Location) => void
  selected: Picked[]
  select: (nodes: Picked[]) => void
  comparison?: CompareEntry[]
  differences: boolean
  dragFrom?: Side
  actions?: React.ReactNode
  pickable?: boolean
}) {
  const { account, trail } = location
  const [shown, setShown] = useState(PAGE)
  const listing = useInfiniteQuery({
    ...transferQueries.browse(wsId, folderRef(location)),
    enabled: !!account && !comparison,
  })
  const all = comparison
    ? compareRows(comparison, side, differences)
    : (listing.data?.pages ?? []).flatMap((page) =>
        page.items.map((node) => ({ node, status: undefined }))
      )
  // A comparison arrives whole, so limit how many rows are drawn at once.
  const rows = comparison ? all.slice(0, shown) : all
  const usable = all.filter((row) => !row.node.unsupported)
  const keys = new Set(selected.map(nodeKey))
  const chosen = usable.filter((row) => keys.has(nodeKey(row.node))).length
  const { setNodeRef, isOver } = useDroppable({
    id: `pane:${side}`,
    disabled: !account,
    data: { side } satisfies DropData,
  })
  const over = isOver && !!dragFrom && dragFrom !== side
  const go = (trail: Location['trail']) => {
    setShown(PAGE)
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
      className="flex min-w-0 flex-col rounded-xl border bg-card"
    >
      <div className="space-y-2 border-b p-3">
        <h3 className="text-xs font-medium text-muted-foreground">{title}</h3>
        <Select value={account} onValueChange={(id) => navigate({ account: id, trail: [] })}>
          <SelectTrigger
            aria-label={`${title} account`}
            className="w-full min-w-0 text-left [&>span]:min-w-0 [&>span]:flex-1"
          >
            <SelectValue placeholder="Select an account" />
          </SelectTrigger>
          <SelectContent className="max-w-[calc(100vw-1rem)]">
            {accounts.map((a) => (
              <SelectItem key={a.id} value={a.id} textValue={a.name}>
                <AccountIdentity
                  name={a.name}
                  slug={a.slug}
                  brand={a.brand}
                  provider={a.provider}
                />
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {account && (
          <div className="flex items-center gap-1">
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
              {[{ id: '', key: '', name: 'Root' }, ...trail].map((crumb, i) => (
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
        <div
          className={cn(
            'sticky top-0 z-10 flex min-h-11 flex-wrap items-center gap-x-2 gap-y-1.5 border-b bg-card px-2 py-1.5 text-xs',
            actions && 'bg-accent'
          )}
        >
          <Checkbox
            aria-label={`Select everything shown in ${title}`}
            checked={chosen === usable.length ? true : chosen ? 'indeterminate' : false}
            onCheckedChange={(on) => select(on === true ? usable.map((row) => row.node) : [])}
          />
          <span className="font-medium">
            {selected.length ? `${selected.length} selected` : 'Select all shown'}
          </span>
          {actions}
        </div>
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
          <p className="p-6 text-center text-muted-foreground">
            Select an account to see its files.
          </p>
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
                    status={status}
                    pickable={pickable}
                    checked={keys.has(nodeKey(node))}
                    toggle={() => toggle(node)}
                    open={() => go([...trail, node])}
                  />
                ))}
              </ul>
            ) : (
              <p className="p-6 text-center text-muted-foreground">
                {comparison && differences ? 'No differences here.' : 'This folder is empty.'}
              </p>
            )}
            {!comparison && listing.isError && (
              <Problem error={listing.error} retry={() => void listing.fetchNextPage()} />
            )}
            {(comparison ? all.length > shown : listing.hasNextPage && !listing.isError) && (
              <Button
                variant="ghost"
                className="w-full"
                disabled={listing.isFetchingNextPage}
                onClick={() => (comparison ? setShown(shown + PAGE) : void listing.fetchNextPage())}
              >
                {listing.isFetchingNextPage ? <BusyLabel>Loading…</BusyLabel> : 'Show more'}
              </Button>
            )}
          </>
        )}
      </div>
    </section>
  )
}
