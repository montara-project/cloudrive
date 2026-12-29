import { formatBytes, hrefToLocation } from '@cloudrive/shared/lib'
import { Button } from '@cloudrive/shared/ui'
import {
  IconAlertTriangle,
  IconChevronRight,
  IconPlus,
  IconRefresh,
  IconX,
} from '@tabler/icons-react'
import { Link } from '@tanstack/react-router'

import type { DriveEntry } from '@/lib/api/services/types/s3'

import illustration from '@/assets/all-files.png'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'

import type { useDriveActions } from './drive-actions'

import { accountHealth, plural } from '../dashboard/dashboard-model'
import { ConnectionDialog } from '../storage/connection-dialog'
import { connectionProviders } from '../storage/connection-providers'

const title = (
  <h1 className="text-[28px] font-black tracking-tight leading-10 max-sm:text-2xl">All Files</h1>
)

export function FirstConnection({ wsId, categories }: { wsId: string; categories?: boolean }) {
  return (
    <>
      {!categories && <div className="border-b pb-3">{title}</div>}
      <div className="flex flex-1 flex-col items-center justify-center gap-3 py-6 text-center lg:pb-[13vh]">
        <img
          src={illustration}
          alt=""
          width={295}
          height={204}
          className="max-h-[22vh] object-contain dark:invert dark:hue-rotate-180 dark:mix-blend-screen"
        />
        <h2 className="text-[26px] font-black tracking-tight leading-tight">
          {categories
            ? 'Connect storage to browse by file type'
            : 'Connect storage to see your files'}
        </h2>
        <p
          className={
            categories
              ? 'max-w-[490px] text-base text-muted-foreground'
              : 'max-w-[460px] text-base text-muted-foreground'
          }
        >
          {categories
            ? 'Find photos, documents and more across your accounts.'
            : 'Browse and search your accounts together.'}{' '}
          Your files stay with their original providers.
        </p>
        <ConnectionDialog wsId={wsId}>
          <Button className="mt-3 h-11 rounded-full bg-[#0078D4] px-5 font-extrabold text-white hover:bg-[#0069BF]">
            <IconPlus />
            Connect account
          </Button>
        </ConnectionDialog>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-x-6 gap-y-3 font-bold text-muted-foreground">
          {Array.from(connectionProviders.values(), ({ src, name }) => (
            <span key={name} className="inline-flex items-center gap-2">
              <img src={src} alt="" width={25} height={25} />
              {name}
            </span>
          ))}
        </div>
      </div>
    </>
  )
}

export function BrowseHeading({
  actions,
  refresh,
  busy,
}: {
  actions: ReturnType<typeof useDriveActions>
  refresh: () => void
  busy: boolean
}) {
  const { orgId, wsId } = useWorkspaceContext()
  const { needSignIn } = accountHealth(undefined, actions.accounts)
  return (
    <>
      {title}
      {needSignIn > 0 && (
        <Link
          {...hrefToLocation('/storage?' + new URLSearchParams({ org: orgId, ws: wsId }))}
          className="inline-flex max-sm:order-last items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1 text-[13px] font-bold text-amber-800 hover:underline dark:bg-amber-950 dark:text-amber-200"
        >
          <IconAlertTriangle className="size-4" />
          {plural(needSignIn, 'account')} {needSignIn === 1 ? 'needs' : 'need'} sign-in
          <IconChevronRight className="size-3.5" />
        </Link>
      )}
      <Button
        size="icon"
        variant="ghost"
        className="ml-auto size-10 text-muted-foreground max-md:size-11"
        aria-label="Refresh files"
        title="Refresh files"
        disabled={busy}
        onClick={refresh}
      >
        <IconRefresh className={busy ? 'animate-spin' : ''} />
      </Button>
    </>
  )
}

export function SelectionSummary({ entries, clear }: { entries: DriveEntry[]; clear: () => void }) {
  const accounts = new Set(entries.map((e) => e.account_id)).size
  const files = entries.every((e) => e.type === 'file' && !e.shortcut)
  return (
    <>
      <Button
        size="icon"
        variant="ghost"
        className="core-action"
        onClick={clear}
        aria-label="Clear selection"
      >
        <IconX />
      </Button>
      <div
        role="status"
        className="mr-auto flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 max-sm:basis-[calc(100%-52px)]"
      >
        <strong className="font-extrabold">
          {plural(entries.length, files ? 'file' : 'item')} selected
        </strong>
        <span className="text-[13.5px] text-muted-foreground">
          {plural(accounts, 'account')}
          {files && ' · ' + formatBytes(entries.reduce((sum, e) => sum + e.size, 0))}
        </span>
      </div>
    </>
  )
}
