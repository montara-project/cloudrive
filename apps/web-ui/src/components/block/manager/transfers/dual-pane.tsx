import { cn } from '@cloudrive/shared/lib'
import { Button, BusyLabel, Label, Switch } from '@cloudrive/shared/ui'
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  pointerWithin,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import { IconArrowsDiff, IconCopy, IconScissors } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import type { TransferPrefill } from '@/lib/api/dtos/transfer-center'

import { transferQueries } from '@/lib/api/queries/transfer-center'

import type { DragData, DropData } from './pane-row'
import type { TransferAccount } from './use-transfer-accounts'

import {
  blocked,
  count,
  folderRef,
  nodeKey,
  pathLabel,
  type Draft,
  type Location,
  type Picked,
  type Side,
} from './model'
import { Pane } from './pane'
import { Problem } from './parts'
import { PrefillPane } from './prefill-pane'

const other = { left: 'right', right: 'left' } as const
const titles = { left: 'First location', right: 'Second location' }

export function DualPane({
  wsId,
  accounts,
  prefill,
  onPrefillUsed,
  start,
}: {
  wsId: string
  accounts: TransferAccount[]
  prefill?: TransferPrefill
  onPrefillUsed?: () => void
  start: (draft: Draft) => void
}) {
  const [places, setPlaces] = useState<Record<Side, Location>>({
    left: { account: '', trail: [] },
    right: { account: '', trail: [] },
  })
  const [selected, setSelected] = useState<Record<Side, Picked[]>>({ left: [], right: [] })
  const [items, setItems] = useState<Picked[]>(prefill?.items ?? [])
  const [dragging, setDragging] = useState<DragData>()
  const [comparing, setComparing] = useState(false)
  const [differences, setDifferences] = useState(false)
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // A long press starts a drag, so a swipe still scrolls the list.
    useSensor(TouchSensor, { activationConstraint: { delay: 300, tolerance: 6 } })
  )
  const both = !!places.left.account && !!places.right.account
  const compare = useQuery({
    ...transferQueries.compare(wsId, folderRef(places.left), folderRef(places.right)),
    enabled: comparing && both && !prefill,
  })
  const comparison = comparing && both ? compare.data : undefined

  const navigate = (side: Side, location: Location) => {
    setPlaces({ ...places, [side]: location })
    setSelected({ ...selected, [side]: [] })
  }
  const draft = (side: Side, operation: Draft['operation'], picked = selected[side]): Draft => ({
    operation,
    source: places[side].account,
    items: picked,
    destination: places[other[side]],
  })
  const name = (id: string) => accounts.find((a) => a.id === id)?.name

  function drop({ active, over }: DragEndEvent) {
    setDragging(undefined)
    const from = active.data.current as DragData | undefined
    const to = over?.data.current as DropData | undefined
    if (!from || !to || from.side === to.side) return
    const picked = selected[from.side]
    const group = picked.some((n) => nodeKey(n) === nodeKey(from.node)) ? picked : [from.node]
    const base = places[to.side]
    // Dropping always proposes a copy. The dialog can switch it to a move.
    start({
      ...draft(from.side, 'copy', group),
      destination: to.folder
        ? {
            ...base,
            trail: [...base.trail, to.folder],
          }
        : base,
    })
  }

  const actions = (make: (operation: Draft['operation']) => Draft) => {
    const copy = make('copy')
    const reason = { copy: blocked(copy), move: blocked(make('move')) }
    const target = `${name(copy.destination.account) ?? ''} ${pathLabel(copy.destination.trail)}`
    return (
      <>
        <div className="ml-auto flex items-center gap-1.5">
          <Button
            size="sm"
            variant={prefill?.operation === 'move' ? 'outline' : 'primary'}
            disabled={!!reason.copy}
            aria-label={`Copy to ${target}`}
            onClick={() => start(copy)}
          >
            <IconCopy /> Copy
          </Button>
          <Button
            size="sm"
            variant={prefill?.operation === 'move' ? 'primary' : 'outline'}
            disabled={!!reason.move}
            aria-label={`Move to ${target}`}
            onClick={() => start(make('move'))}
          >
            <IconScissors /> Move
          </Button>
        </div>
        <p className="w-full min-w-0 text-xs text-muted-foreground wrap-anywhere" role="status">
          {reason.copy || reason.move || (
            <>
              To <span className="font-medium text-foreground">{target}</span>
            </>
          )}
        </p>
      </>
    )
  }

  const pane = (side: Side) => (
    <div className="min-w-0 space-y-3">
      <Pane
        // A new folder starts at the top with its own paging.
        key={JSON.stringify([places[side].account, folderRef(places[side])])}
        wsId={wsId}
        side={side}
        title={prefill ? 'Destination' : titles[side]}
        accounts={
          prefill ? accounts.filter((account) => account.id !== prefill.account_id) : accounts
        }
        location={places[side]}
        navigate={(location) => navigate(side, location)}
        selected={selected[side]}
        select={(nodes) => setSelected({ ...selected, [side]: nodes })}
        comparison={comparison?.entries}
        differences={differences}
        dragFrom={dragging?.side}
        actions={!prefill && selected[side].length > 0 && actions((op) => draft(side, op))}
        pickable={!prefill}
      />
    </div>
  )

  if (prefill)
    return (
      <DndContext>
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="min-w-0 space-y-3">
            <PrefillPane
              actions={actions((operation) => ({
                operation,
                source: prefill.account_id,
                items,
                destination: places.right,
              }))}
              account={name(prefill.account_id)}
              items={items}
              change={setItems}
              dismiss={() => onPrefillUsed?.()}
            />
          </div>
          {pane('right')}
        </div>
      </DndContext>
    )

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={(args) => {
        // A folder row sits inside its pane. Prefer the row.
        const hits = pointerWithin(args)
        const row = hits.find((hit) => !String(hit.id).startsWith('pane:'))
        return row ? [row] : hits
      }}
      onDragStart={({ active }) => setDragging(active.data.current as DragData)}
      onDragCancel={() => setDragging(undefined)}
      onDragEnd={drop}
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <Button
            variant="outline"
            aria-pressed={comparing}
            disabled={!both}
            className={cn(comparing && 'border-primary text-primary')}
            onClick={() => {
              setComparing(!comparing)
              setSelected({ left: [], right: [] })
            }}
          >
            <IconArrowsDiff /> {comparing ? 'Stop comparing' : 'Compare folders'}
          </Button>
          {comparison && (
            <Label className="flex items-center gap-2 font-normal">
              <Switch
                size="sm"
                checked={differences}
                onCheckedChange={(on) => {
                  setDifferences(on)
                  setSelected({ left: [], right: [] })
                }}
              />
              Differences only
            </Label>
          )}
          <p className="min-w-0 flex-1 basis-56 text-xs text-muted-foreground">
            {comparing && both && compare.isFetching ? (
              <BusyLabel>Comparing folders…</BusyLabel>
            ) : comparison ? (
              comparison.truncated ? (
                'These folders are too large to compare fully. Some items are missing here.'
              ) : (
                'Compares this level only, not the contents of subfolders.'
              )
            ) : both ? (
              'Select items, or drag them to the other location.'
            ) : (
              'Choose an account on each side.'
            )}
          </p>
        </div>
        {comparing && both && compare.isError && (
          <Problem error={compare.error} retry={() => void compare.refetch()} />
        )}
        <div className="grid gap-4 lg:grid-cols-2">
          {pane('left')}
          {pane('right')}
        </div>
      </div>
      <DragOverlay dropAnimation={null}>
        {dragging && (
          <span className="inline-flex max-w-60 rounded-lg border bg-background px-3 py-2 text-sm font-medium shadow-lg">
            <span className="truncate">
              {selected[dragging.side].some((n) => nodeKey(n) === nodeKey(dragging.node))
                ? count(selected[dragging.side].length, 'item')
                : dragging.node.name}
            </span>
          </span>
        )}
      </DragOverlay>
    </DndContext>
  )
}
