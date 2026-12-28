import { formatBytes } from '@cloudrive/shared/lib'
import { Button } from '@cloudrive/shared/ui'
import { IconFolderFilled, IconX } from '@tabler/icons-react'

import FileIcon from '@/components/block/dashboard/file-icon'

import { count, nodeKey, type Picked } from './model'

/** Files handed over by another Storage Manager screen, shown in place of the first pane. */
export function PrefillPane({
  account,
  items,
  change,
  actions,
  dismiss,
}: {
  account?: string
  items: Picked[]
  change: (items: Picked[]) => void
  actions: React.ReactNode
  dismiss: () => void
}) {
  return (
    <section
      aria-label="Selected files"
      className="flex min-w-0 flex-col rounded-xl border bg-card"
    >
      <div className="flex items-start justify-between gap-2 border-b p-3">
        <div className="min-w-0 space-y-1 wrap-anywhere">
          <h3 className="text-xs font-medium text-muted-foreground">Selected files</h3>
          <p className="text-sm font-medium">
            {count(items.length, 'item')} from {account ?? 'an account that is not available'}
          </p>
          <p className="text-xs text-muted-foreground">
            Open the destination folder, then choose Copy or Move.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={dismiss}>
          Clear
        </Button>
      </div>
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b bg-accent p-2">
        {actions}
      </div>
      <ul className="max-h-[52dvh] divide-y overflow-y-auto text-sm">
        {items.map((item) => (
          <li key={nodeKey(item)} className="flex min-h-11 items-center gap-2 px-3 py-1.5">
            {item.folder ? (
              <IconFolderFilled className="size-5 shrink-0 text-primary" />
            ) : (
              <FileIcon fileName={item.name} className="size-7" />
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium" title={item.key || item.name}>
                {item.name}
              </p>
              {!item.folder && (
                <p className="text-xs text-muted-foreground">
                  {item.size === null ? 'Size unknown' : formatBytes(item.size)}
                </p>
              )}
            </div>
            <Button
              size="sm"
              variant="ghost"
              aria-label={`Remove ${item.name}`}
              onClick={() => change(items.filter((i) => i !== item))}
            >
              <IconX />
            </Button>
          </li>
        ))}
      </ul>
    </section>
  )
}
