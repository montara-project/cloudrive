import { cn } from '@cloudrive/shared/lib'
import { Button } from '@cloudrive/shared/ui'
import { IconMapPin } from '@tabler/icons-react'

import { floorSquares, type RoomUsage } from './workspaces-parts'

export function RoomTile({
  room,
  selected,
  onSelect,
  onSwitch,
}: {
  room: RoomUsage
  selected: boolean
  onSelect: () => void
  onSwitch: () => void
}) {
  const squares = floorSquares(room)
  const cols = Math.max(1, Math.round(Math.sqrt(Math.min(room.totalGB, 100))))
  const rows = Math.ceil(room.totalGB / cols)
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') onSelect()
      }}
      className={cn(
        'relative flex min-w-[220px] max-w-[560px] flex-1 cursor-pointer flex-col rounded-md border-2 bg-white p-3 shadow-xs transition-colors dark:bg-card',
        selected
          ? 'border-primary ring-1 ring-primary/30'
          : 'border-[#d6dee8] hover:border-primary/60',
        room.isCurrent && 'border-primary'
      )}
      style={{ minHeight: 280 }}
      aria-label={`${room.workspace.name}, ${room.usedGB} of ${room.totalGB} GB used${room.isCurrent ? ', current' : ''}`}
    >
      <div className="mb-2 flex items-baseline gap-2">
        <span className="font-nunito text-base font-extrabold tracking-tight">
          {room.workspace.name}
        </span>
        {room.isCurrent && (
          <span className="rounded-full bg-primary px-2 py-px text-[10px] font-bold text-white">
            Current
          </span>
        )}
      </div>
      <p className="mb-2.5 text-[11.5px] font-bold">
        {room.usedGB} / {room.totalGB} GB
        <span className="font-normal text-muted-foreground">
          {' '}
          ·{' '}
          {room.memberCount === null
            ? 'members unknown'
            : room.memberCount === 1
              ? 'just you'
              : `${room.memberCount} people`}
        </span>
      </p>

      <div
        className="grid flex-1 content-start gap-[6px]"
        style={{ gridTemplateColumns: `repeat(${cols}, minmax(0,1fr))` }}
        aria-hidden="true"
      >
        {squares.map((sq, i) => (
          <span
            key={i}
            className={cn(
              'aspect-square w-full rounded-[4px]',
              sq.filled
                ? 'bg-primary'
                : sq.partial > 0
                  ? 'bg-primary/40'
                  : 'bg-[#eef6fd] dark:bg-muted/50'
            )}
          />
        ))}
      </div>

      <div className="mt-3 flex items-center justify-between gap-2">
        {room.isCurrent ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0f172b] px-2.5 py-1 text-[12px] font-bold text-white">
            <IconMapPin className="size-3" aria-hidden="true" />
            You&apos;re in {room.workspace.name}
          </span>
        ) : (
          <Button
            size="sm"
            className="h-8 rounded-full px-4 text-xs font-bold"
            onClick={(e) => {
              e.stopPropagation()
              onSwitch()
            }}
          >
            Switch here
          </Button>
        )}
        <span className="font-geist-mono text-[10px] text-muted-foreground">
          {rows}×{cols}
        </span>
      </div>
    </div>
  )
}
