import { formatBytes } from '@cloudrive/shared/lib'
import {
  Button,
  Sheet,
  SheetTrigger,
  SheetContent,
  SheetTitle,
  SheetHeader,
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
        <SheetContent className="w-full overflow-auto sm:max-w-lg">
          <SheetHeader>
            <SheetTitle className="wrap-anywhere pr-6">{entry.name}</SheetTitle>
            <SheetDescription>File details</SheetDescription>
          </SheetHeader>
          <dl className="grid grid-cols-[auto_1fr] gap-4 px-4 text-sm wrap-anywhere [&_dt]:text-muted-foreground">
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
        </SheetContent>
      </Sheet>
    </span>
  )
}
