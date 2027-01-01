import { Button, Checkbox } from '@cloudrive/shared/ui'
import { IconTags, IconFolderShare, IconTrash, IconX } from '@tabler/icons-react'

import type { usePoolSelection } from './pool-batch'

type Props = {
  selection: ReturnType<typeof usePoolSelection>
  total?: number
  floating?: boolean
  warning?: string
  collect?: () => void
  move?: () => void
  trash?: () => void
}

const action = 'h-8 max-md:h-11 rounded-full px-3 font-extrabold shadow-none'

export function PoolBatchBar({ selection, total, move, trash, floating, collect, warning }: Props) {
  const count = selection.selected.length
  return (
    <div
      role="toolbar"
      aria-label="Selected items"
      className={
        floating
          ? 'fixed bottom-4 left-1/2 -translate-x-1/2 z-30 flex w-max max-w-[95vw] flex-wrap items-center justify-center gap-1 rounded-2xl border bg-card px-3 py-2 shadow-lg'
          : 'sticky top-0 z-20 flex min-h-11 flex-wrap items-center gap-1 rounded-t-[14px] border-b bg-card px-3 @min-[48rem]:px-4'
      }
    >
      {floating ? (
        <span aria-live="polite" className="font-bold">
          {count} selected{' '}
          {warning && <span className="block text-xs text-muted-foreground">{warning}</span>}
        </span>
      ) : (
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
      )}
      {count > 0 && (
        <>
          <Button variant="ghost" className={action} disabled={!move} onClick={move}>
            <IconFolderShare /> Move
          </Button>
          {collect && (
            <Button variant="ghost" className={action} onClick={collect}>
              <IconTags /> Add to collection
            </Button>
          )}
          <Button
            variant="ghost"
            disabled={!trash}
            className={action + ' text-destructive'}
            onClick={trash}
          >
            <IconTrash /> Move to Trash
          </Button>
          <Button
            variant="ghost"
            size={floating ? 'sm' : 'icon'}
            className={floating ? action : 'size-8 max-md:size-11'}
            title="Clear selection"
            aria-label="Clear selection"
            onClick={() => selection.set(false)}
          >
            <IconX /> {floating && 'Clear'}
          </Button>
        </>
      )}
    </div>
  )
}
