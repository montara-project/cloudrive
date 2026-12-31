import { formatBytes } from '@cloudrive/shared/lib'
import {
  Button,
  Sheet,
  SheetTrigger,
  SheetContent,
  SheetTitle,
  SheetDescription,
} from '@cloudrive/shared/ui'
import { IconEye, IconInfoCircle, IconUsers } from '@tabler/icons-react'

import type { DriveEntry } from '@/lib/api/services/types/s3'

export function Access({ entry }: { entry: DriveEntry }) {
  if (entry.unlinked) return 'Unlinked'
  if (entry.read_only)
    return (
      <>
        <IconEye className="size-4" />
        View only
      </>
    )
  if (entry.source === 'shared_with_me' || entry.source === 'shared_drive')
    return (
      <>
        <IconUsers className="size-4" />
        Shared
      </>
    )
  // A listing without sharing metadata cannot establish that a file is private.
  return (
    <span aria-label="Sharing status unknown" title="Sharing status unknown">
      —
    </span>
  )
}

export function FileInfo({
  entry,
  prefix,
  tabIndex,
}: {
  entry: DriveEntry
  prefix: string
  tabIndex: number
}) {
  return (
    <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <Sheet>
        <SheetTrigger asChild>
          <Button
            className="core-action"
            variant="ghost"
            tabIndex={tabIndex}
            aria-label={'Details for ' + entry.name}
            title="File details"
          >
            <IconInfoCircle />
          </Button>
        </SheetTrigger>
        <SheetContent className="gap-0 font-nunito text-sm text-[#14243c] [--primary:#0078d4] [--muted-foreground:#465f7c] data-[side=right]:w-full data-[side=right]:sm:max-w-lg dark:text-foreground dark:[--muted-foreground:#d1dbea] dark:[--primary:#9addff]">
          <header className="flex min-h-[68px] items-center border-b px-5 sm:px-7">
            <div className="min-w-0 py-3 pr-10">
              <SheetTitle className="font-extrabold text-lg wrap-anywhere">{entry.name}</SheetTitle>
              <SheetDescription>File details</SheetDescription>
            </div>
          </header>
          <div className="scrollbar-seamless min-h-0 flex-1 overflow-y-auto p-5 sm:p-7">
            <dl className="grid grid-cols-[auto_1fr] gap-4 wrap-anywhere [&_dt]:text-muted-foreground">
              <dt>Account</dt>
              <dd>{entry.account_name}</dd>
              <dt>Location</dt>
              <dd>
                /{prefix}
                {entry.name}
              </dd>
              <dt>Access</dt>
              <dd className="flex gap-1">
                <Access entry={entry} />
              </dd>
              {entry.type === 'file' && !entry.shortcut && (
                <>
                  <dt>Size</dt>
                  <dd>{formatBytes(entry.size)}</dd>
                </>
              )}
              {entry.last_modified && !entry.last_modified.startsWith('0001-') && (
                <>
                  <dt>Modified</dt>
                  <dd>{new Date(entry.last_modified).toLocaleString()}</dd>
                </>
              )}
            </dl>
          </div>
        </SheetContent>
      </Sheet>
    </span>
  )
}
