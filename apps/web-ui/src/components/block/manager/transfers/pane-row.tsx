import { cn, formatBytes } from '@cloudrive/shared/lib'
import { Badge, Checkbox } from '@cloudrive/shared/ui'
import { useDraggable, useDroppable } from '@dnd-kit/core'
import { IconChevronRight, IconFolderFilled } from '@tabler/icons-react'

import type { CompareStatus, TransferNode } from '@/lib/api/dtos/transfer-center'

import FileIcon from '@/components/block/dashboard/file-icon'

import { compareLabels, nodeKey, reasonLabel, type Side } from './model'

/** `group` is everything the drag carries: the selection, or just this row. */
export type DragData = { side: Side; node: TransferNode; group: TransferNode[] }
export type DropData = { side: Side; folder?: TransferNode }

const tones = {
  same: 'success',
  different: 'warning',
  unknown: 'secondary',
  left_only: 'info',
  right_only: 'info',
} as const

export function PaneRow({
  side,
  dragFrom,
  node,
  group,
  status,
  checked,
  pickable,
  limitReached,
  toggle,
  open,
}: {
  side: Side
  dragFrom?: Side
  node: TransferNode
  group: TransferNode[]
  status?: CompareStatus
  checked: boolean
  pickable: boolean
  limitReached: boolean
  toggle: () => void
  open: () => void
}) {
  const id = `${side}:${nodeKey(node)}`
  const drag = useDraggable({
    id,
    disabled: !pickable || !!node.unsupported,
    data: { side, node, group } satisfies DragData,
  })
  const drop = useDroppable({
    id,
    disabled: !node.folder || !!node.unsupported,
    data: { side, folder: node } satisfies DropData,
  })
  const over = drop.isOver && !!dragFrom && dragFrom !== side
  return (
    <li
      ref={(element) => {
        drag.setNodeRef(element)
        drop.setNodeRef(element)
      }}
      // Checkboxes and the Copy and Move buttons are the keyboard route, so
      // the row takes pointer listeners without posing as a button.
      {...drag.listeners}
      data-node={node.name}
      className={cn(
        'flex min-h-[49px] items-center gap-3 px-4 py-1.5 select-none',
        checked && 'bg-blue-50 dark:bg-blue-950',
        over && 'bg-primary/10 ring-2 ring-primary ring-inset',
        drag.isDragging && 'opacity-50'
      )}
    >
      {pickable && (
        <Checkbox
          className="size-4 rounded"
          aria-label={`Select ${node.name}`}
          checked={checked}
          disabled={!!node.unsupported || (limitReached && !checked)}
          onCheckedChange={toggle}
        />
      )}
      {node.folder ? (
        <span className="flex size-7 shrink-0 items-center justify-center">
          <IconFolderFilled className="size-5 text-primary" />
        </span>
      ) : (
        <FileIcon fileName={node.name} className="size-7" />
      )}
      <div className="min-w-0 flex-1">
        {node.folder && !node.unsupported ? (
          <button
            type="button"
            title={node.name}
            onClick={open}
            className="flex max-w-full items-center gap-1 rounded text-start font-bold hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <span className="truncate">{node.name}</span>
            <IconChevronRight className="size-4 shrink-0 text-muted-foreground" />
          </button>
        ) : (
          <p className="truncate font-bold" title={node.name}>
            {node.name}
          </p>
        )}
        <p className="text-xs text-muted-foreground wrap-anywhere">
          {node.unsupported
            ? reasonLabel(node.unsupported)
            : [node.move_blocked && (node.move_blocked === 'shared' ? 'Shared' : 'Copy only')]
                .filter(Boolean)
                .join(' · ')}
        </p>
      </div>
      <span className="text-[13px] text-muted-foreground" title={node.modified_at ?? undefined}>
        {node.folder ? '—' : node.size === null ? 'Unknown' : formatBytes(node.size)}
      </span>
      {status && (
        <Badge appearance="light" size="sm" variant={tones[status]} className="shrink-0">
          {compareLabels[status]}
        </Badge>
      )}
    </li>
  )
}
