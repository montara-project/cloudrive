import { Button, Sheet, SheetContent, SheetTitle, SheetClose } from '@cloudrive/shared/ui'
import {
  IconUsers,
  IconExternalLink,
  IconChevronLeft,
  IconChevronRight,
  IconX,
} from '@tabler/icons-react'
import { useRef, useState } from 'react'

import type { DriveEntry } from '@/lib/api/services/types/s3'

import { Panel, type Target, type Details } from './access703-panel'
import { primaryButton } from './shared-controls'

export { GoogleIcon } from './access703-panel'

export const googleLink = (id: string) =>
  'https://drive.google.com/open?id=' + encodeURIComponent(id)

export function AccessButton703({
  label = 'Google access',
  entries,
  index = 0,
  names,
  accountName,
  itemName,
  ...props
}: Target & {
  label?: string
  entries?: DriveEntry[]
  index?: number
  names?: Map<string, string>
  accountName?: string
  itemName?: string
}) {
  const [selection, set] = useState<{ rows?: DriveEntry[]; at: number }>()
  const trigger = useRef<HTMLButtonElement>(null)
  const row = selection?.rows?.[selection.at]
  const title = itemName || entries?.[index]?.name
  return (
    <>
      <Button
        ref={trigger}
        size="sm"
        variant="ghost"
        aria-label={title ? label + ' for ' + title : label}
        className="h-8 px-2 text-[13px] font-bold text-muted-foreground hover:bg-primary/10 hover:text-primary max-md:h-11"
        onClick={() => set({ rows: entries, at: index })}
      >
        <IconUsers />
        {label}
      </Button>
      {selection && (
        <Access703
          {...props}
          id={row?.id ?? props.id}
          account={row?.account_id ?? props.account}
          entry={row}
          accountName={row ? names?.get(row.account_id) : accountName}
          open
          onOpenChange={(open) => {
            if (!open) {
              set(undefined)
              trigger.current?.focus()
            }
          }}
          previous={
            selection.at > 0 ? () => set({ ...selection, at: selection.at - 1 }) : undefined
          }
          next={
            selection.at + 1 < (selection.rows?.length ?? 0)
              ? () => set({ ...selection, at: selection.at + 1 })
              : undefined
          }
        />
      )}
    </>
  )
}

export function Access703({
  open,
  onOpenChange,
  previous,
  next,
  entry,
  accountName,
  ...target
}: Target &
  Details & {
    open: boolean
    onOpenChange: (open: boolean) => void
    previous?: () => void
    next?: () => void
  }) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        data-google-access=""
        showCloseButton={false}
        className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-lg font-nunito [--primary:#0078d4] [--muted-foreground:#465f7c] dark:[--muted-foreground:#d1dbea] dark:[--primary:#9addff]"
      >
        <header className="flex items-center gap-1 border-b min-h-[68px] pl-5 pr-3 sm:pl-7">
          <SheetTitle className="mr-auto font-extrabold text-lg">Google access</SheetTitle>
          {entry && (
            <>
              <Button
                variant="ghost"
                size="icon"
                className="core-action"
                disabled={!previous}
                onClick={previous}
                aria-label="Previous item"
              >
                <IconChevronLeft />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="core-action"
                disabled={!next}
                onClick={next}
                aria-label="Next item"
              >
                <IconChevronRight />
              </Button>
              <span className="h-5 border-r mx-2" />
            </>
          )}
          <SheetClose asChild>
            <Button size="icon" variant="ghost" className="core-action" aria-label="Close">
              <IconX />
            </Button>
          </SheetClose>
        </header>
        {open && (
          <div
            key={target.account + ':' + target.id}
            className="scrollbar-seamless flex-1 overflow-y-auto p-5 sm:p-7"
          >
            <Panel
              target={target}
              entry={entry}
              accountName={accountName}
              close={() => onOpenChange(false)}
            />
          </div>
        )}
        <footer className="mt-auto flex flex-wrap justify-between gap-2 px-4 py-5 sm:px-7">
          <Button
            asChild
            variant="outline"
            className="rounded-[10px] border-border shadow-none font-bold max-sm:px-2 max-sm:h-11"
          >
            <a href={googleLink(target.id)} target="_blank" rel="noreferrer">
              <IconExternalLink />
              Open in Google Drive
            </a>
          </Button>
          <SheetClose asChild>
            <Button className={primaryButton}>Done</Button>
          </SheetClose>
        </footer>
      </SheetContent>
    </Sheet>
  )
}
