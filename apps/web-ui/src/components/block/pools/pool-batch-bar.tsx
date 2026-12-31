import { Button, Checkbox } from '@cloudrive/shared/ui'
import { IconFolderShare, IconTrash, IconX } from '@tabler/icons-react'

import type { usePoolSelection } from './pool-batch'

type Props = {
  selection: ReturnType<typeof usePoolSelection>
  total: number
  move: () => void
  trash: () => void
}

const action = 'h-8 max-md:h-11 rounded-full px-3 font-extrabold shadow-none'

export function PoolBatchBar({ selection, total, move, trash }: Props) {
  const count = selection.selected.length
  return (
    <div
      role="toolbar"
      aria-label="Selected items"
      className="sticky top-0 z-20 flex min-h-11 flex-wrap items-center gap-1 rounded-t-[14px] border-b bg-card px-3 @min-[48rem]:px-4"
    >
      <label className="mr-auto flex min-h-8 cursor-pointer items-center gap-2.5 font-bold max-md:min-h-11">
        <Checkbox
          size="sm"
          checked={selection.all || (count > 0 && 'indeterminate')}
          onCheckedChange={() => selection.set(!selection.all)}
        />
        <span aria-live="polite">
          {count ? `${count} of ${total} shown selected` : `Select all ${total} shown`}
        </span>
      </label>
      {count > 0 && (
        <>
          <Button variant="ghost" className={action} onClick={move}>
            <IconFolderShare /> Move
          </Button>
          <Button variant="ghost" className={action + ' text-destructive'} onClick={trash}>
            <IconTrash /> Move to Trash
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 max-md:size-11"
            title="Clear selection"
            aria-label="Clear selection"
            onClick={() => selection.set(false)}
          >
            <IconX />
          </Button>
        </>
      )}
    </div>
  )
}
