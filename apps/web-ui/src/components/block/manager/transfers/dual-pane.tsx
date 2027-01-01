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
import { IconArrowsDiff } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { createPortal } from 'react-dom'

import type { TransferPrefill } from '@/lib/api/dtos/transfer-center'

import { parsePoolRef } from '@/lib/api/pool-ref'
import { capacityQueries } from '@/lib/api/queries/manager-capacity'
import { transferQueries } from '@/lib/api/queries/transfer-center'

import type { TransferStart } from '../overview-model'
import type { DragData, DropData } from './pane-row'
import type { TransferAccount } from './use-transfer-accounts'

import { ActionBar, Actions } from './actions'
import {
  count,
  folderRef,
  nodeKey,
  type Draft,
  type Location,
  type Picked,
  type Side,
} from './model'
import { Pane } from './pane'
import { Problem } from './parts'
import { PrefillPane } from './prefill-pane'
import { usePaneRows } from './use-pane-rows'

const other = { left: 'right', right: 'left' } as const
const titles = { left: 'First location', right: 'Second location' }

export function DualPane({
  wsId,
  compareSlot,
  accounts,
  initial,
  prefill,
  onPrefillUsed,
  start: openDraft,
}: {
  wsId: string
  compareSlot: HTMLDivElement | null
  accounts: TransferAccount[]
  initial?: TransferStart
  prefill?: TransferPrefill
  onPrefillUsed?: () => void
  start: (draft: Draft & { clearSubmitted: () => void }) => void
}) {
  const valid = (id: string) => (accounts.some((a) => a.id === id) ? id : '')
  const [places, setPlaces] = useState<Record<Side, Location>>(() => ({
    left: {
      account: initial ? valid(initial.source) : prefill ? '' : (accounts[0]?.id ?? ''),
      trail: [],
    },
    right: {
      account: initial
        ? valid(initial.destination)
        : (accounts.find((a) => a.id !== (prefill?.account_id ?? accounts[0]?.id))?.id ?? ''),
      trail: [],
    },
  }))
  const capacity = useQuery(capacityQueries.overview(wsId))
  const find = (id: string) => capacity.data?.accounts.find((a) => a.account_id === id)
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
  const view = { wsId, differences, comparison: comparison?.entries }
  // Only rows still on screen count, so a refreshed folder never sends an old pick.
  const views = {
    left: usePaneRows({ ...view, side: 'left', location: places.left, picked: selected.left }),
    right: usePaneRows({ ...view, side: 'right', location: places.right, picked: selected.right }),
  }
  const name = (id: string) => accounts.find((a) => a.id === id)?.name

  function start(draft: Draft) {
    const side = draft.source === places.left.account ? 'left' : 'right'
    const keys = new Set(draft.items.map(nodeKey))
    openDraft({
      ...draft,
      clearSubmitted: () =>
        setSelected((current) => ({
          ...current,
          [side]: current[side].filter((item) => !keys.has(nodeKey(item))),
        })),
    })
  }

  function drop({ active, over }: DragEndEvent) {
    setDragging(undefined)
    const from = active.data.current as DragData | undefined
    const to = over?.data.current as DropData | undefined
    if (!from || !to || from.side === to.side) return
    const base = places[to.side]
    // Dropping always proposes a copy. The dialog can switch it to a move.
    start({
      operation: 'copy',
      source: places[from.side].account,
      items: from.group,
      destination: to.folder
        ? {
            ...base,
            trail: [...base.trail, to.folder],
          }
        : base,
    })
  }

  const pane = (side: Side) => (
    <div className="min-w-0 space-y-3">
      <Pane
        capacity={find(places[side].account)}
        // A new folder starts at the top with its own paging.
        key={JSON.stringify([places[side].account, folderRef(places[side])])}
        side={side}
        title={prefill ? 'Destination' : titles[side]}
        accounts={
          prefill ? accounts.filter((account) => account.id !== prefill.account_id) : accounts
        }
        location={places[side]}
        navigate={(location) => navigate(side, location)}
        view={views[side]}
        select={(nodes) => setSelected({ ...selected, [side]: nodes })}
        comparison={!!comparison}
        differences={differences}
        dragFrom={dragging?.side}
        // Files can only be sent to a pool.
        pickable={!prefill && !parsePoolRef(places[side].account)}
      />
    </div>
  )

  const sending = (['left', 'right'] as const).filter((side) => views[side].selected.length)

  if (prefill)
    return (
      <DndContext>
        <div className="space-y-3">
          <div className="grid gap-4 @3xl:grid-cols-2">
            <PrefillPane
              account={name(prefill.account_id)}
              items={items}
              change={setItems}
              dismiss={() => onPrefillUsed?.()}
            />
            {pane('right')}
          </div>
          <ActionBar>
            <Actions
              draft={{ source: prefill.account_id, items, destination: places.right }}
              prefer={prefill.operation}
              name={name}
              start={start}
            />
          </ActionBar>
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
        {compareSlot &&
          createPortal(
            <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2 text-sm">
              <Button
                variant="outline"
                aria-pressed={comparing}
                disabled={!both}
                className={cn(
                  'order-last rounded-full border-border px-4 font-bold text-primary shadow-none',
                  comparing && 'border-primary text-primary'
                )}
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
              <p className="min-w-0 text-[13px] text-muted-foreground">
                {comparing && both && compare.isFetching ? (
                  <BusyLabel>Comparing folders…</BusyLabel>
                ) : comparison ? (
                  comparison.truncated ? (
                    'These folders are too large to compare fully. Some items are missing here.'
                  ) : (
                    'Compares this level only, not the contents of subfolders.'
                  )
                ) : both ? (
                  'Compare files in these folders only'
                ) : (
                  'Choose a location on each side.'
                )}
              </p>
            </div>,
            compareSlot
          )}
        {comparing && both && compare.isError && (
          <Problem error={compare.error} retry={() => void compare.refetch()} />
        )}
        <div className="grid gap-4 @3xl:grid-cols-2">
          {pane('left')}
          {pane('right')}
        </div>
        {sending.length > 0 && (
          <ActionBar>
            {sending.map((side) => (
              <Actions
                prefer={initial?.source === places[side].account ? 'move' : 'copy'}
                clear={() => setSelected({ ...selected, [side]: [] })}
                available={find(places[other[side]].account)?.available_bytes}
                key={side}
                draft={{
                  source: places[side].account,
                  items: views[side].selected,
                  destination: places[other[side]],
                }}
                name={name}
                start={start}
              />
            ))}
          </ActionBar>
        )}
      </div>
      <DragOverlay dropAnimation={null}>
        {dragging && (
          <span className="inline-flex max-w-60 rounded-lg border bg-background px-3 py-2 text-sm font-medium shadow-lg">
            <span className="truncate">
              {dragging.group.length > 1
                ? count(dragging.group.length, 'item')
                : dragging.node.name}
            </span>
          </span>
        )}
      </DragOverlay>
    </DndContext>
  )
}
