import { hrefToLocation, toastAxiosError } from '@cloudrive/shared/lib'
import { Button } from '@cloudrive/shared/ui'
import {
  IconArrowBackUp,
  IconArrowUpRight,
  IconFolder,
  IconStarOff,
  IconX,
} from '@tabler/icons-react'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'

import { AccountIdentity } from '@/components/layout/account-identity'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'

import type { useDriveActions } from './drive-actions'
import type { RecentEntry } from './recent-display'

import { connectionProviders } from '../storage/connection-providers'
import { readHref } from './google-read-link'
import { ShortcutIcon } from './shortcut-icon'
import StarToggle from './star-toggle'
import { setDeviceStar } from './starred-display'

export function useBookmarkActions(actions: ReturnType<typeof useDriveActions>, device: boolean) {
  const [removed, setRemoved] = useState<RecentEntry>()
  const older = (entry: RecentEntry) => device && entry.provider_slug === 'google_drive'
  function canChange(entry: RecentEntry) {
    if (device) return !older(entry)
    return (
      !!entry.id &&
      !entry.unlinked &&
      (!entry.read_only || !!entry.shortcut) &&
      actions.targets.some((t) => t.id === entry.account_id && t.kind === 'google')
    )
  }
  function change(entry: RecentEntry, starred: boolean) {
    if (!canChange(entry)) return
    const done = () => setRemoved(starred ? undefined : entry)
    if (device) {
      setDeviceStar(actions.wsId, entry, starred)
      done()
    } else {
      actions.star.mutate(
        {
          account: entry.account_id,
          id: entry.id,
          key: entry.prefix + entry.name,
          starred,
        },
        { onSuccess: done, onError: toastAxiosError }
      )
    }
  }
  return {
    device,
    removed,
    older,
    canChange,
    change,
    dismiss: () => setRemoved(undefined),
    busy: !device && actions.star.isPending,
  }
}
export type Bookmarks = ReturnType<typeof useBookmarkActions>

export function BookmarkButton({ file, bookmarks }: { file: RecentEntry; bookmarks: Bookmarks }) {
  return (
    <span className="inline-flex [&_button]:rounded-lg [&_button]:text-amber-500 [&_button:hover]:bg-amber-100 [&_button:disabled]:cursor-default [&_button:disabled]:opacity-60 dark:[&_button:hover]:bg-amber-950 max-md:[&_button]:size-11">
      <StarToggle
        active
        label={
          file.name +
          (bookmarks.device ? ' on this device' : ' for everyone using ' + file.account_name)
        }
        disabled={bookmarks.busy || !bookmarks.canChange(file)}
        onToggle={() => bookmarks.change(file, false)}
      />
    </span>
  )
}

export function BookmarkUndo({ bookmarks }: { bookmarks: Bookmarks }) {
  const file = bookmarks.removed
  if (!file) return null
  return (
    <div className="flex min-h-9 max-w-full items-center gap-2 rounded-[10px] bg-[#172d49] px-3 py-0.5 text-[13px] font-bold text-white @max-[44rem]:w-full @max-[26rem]:flex-wrap">
      <IconStarOff className="size-4 shrink-0 text-amber-400" />
      <span role="status" className="min-w-0 flex-1 wrap-anywhere @max-[26rem]:basis-[80%]">
        Unstarred {file.name}{' '}
        {bookmarks.device ? 'on this device' : 'for everyone using ' + file.account_name}.
      </span>
      <Button
        variant="ghost"
        size="sm"
        className="ml-auto h-7 min-h-0 gap-1 text-sky-200 hover:bg-white/10 hover:text-white max-md:h-11"
        disabled={bookmarks.busy || !bookmarks.canChange(file)}
        onClick={() => bookmarks.change(file, true)}
      >
        <IconArrowBackUp /> Undo
      </Button>
      <Button
        size="icon"
        variant="ghost"
        aria-label="Dismiss notification"
        className="size-7 min-h-0 text-white hover:bg-white/10 hover:text-white max-md:size-11"
        onClick={bookmarks.dismiss}
      >
        <IconX />
      </Button>
    </div>
  )
}

export function FileAccount({ file, brand }: { file: RecentEntry; brand?: string }) {
  const provider = connectionProviders.get(file.provider_slug ?? '')
  if (!provider || brand || file.bucket)
    return <AccountIdentity name={file.account_name} slug={file.provider_slug} brand={brand} />
  return (
    <>
      <img src={provider.src} alt={provider.name} className="size-[18px] shrink-0" />
      <span className="truncate" title={file.account_name}>
        {file.account_name}
      </span>
    </>
  )
}

export function StarredFolder({ file, bookmarks }: { file: RecentEntry; bookmarks: Bookmarks }) {
  const { orgId, wsId } = useWorkspaceContext()
  const older = bookmarks.older(file)
  const params = new URLSearchParams({
    org: orgId,
    ws: wsId,
    account: file.account_id,
    prefix: file.prefix + file.name + '/',
  })
  if (file.id && file.provider_slug === 'google_drive') params.set('folderId', file.id)
  const href = file.read_only
    ? readHref(orgId, wsId, file.account_id, file.id, false)
    : '/drive?' + params
  return (
    <li className="flex min-h-[86px] items-center gap-2 rounded-2xl border px-3.5 py-2 hover:bg-muted/40">
      <Link
        {...hrefToLocation(href)}
        disabled={file.unlinked && !file.read_only}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-lg hover:text-primary focus-visible:ring-2"
      >
        <ShortcutIcon shortcut={file.shortcut}>
          <span className="grid size-[42px] shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
            <IconFolder className="size-6" />
          </span>
        </ShortcutIcon>
        <span className="min-w-0">
          <span className="block truncate text-[15px] font-extrabold" title={file.name}>
            {file.name}
          </span>
          <span className="mt-1 flex items-center gap-1.5 text-[13px] font-semibold text-muted-foreground">
            <FileAccount file={file} />
          </span>
          {older && <span className="text-xs">Older bookmark</span>}
        </span>
      </Link>
      {older ? (
        <Link
          {...hrefToLocation(href)}
          aria-label={'Open ' + file.name + ' in My Drive'}
          className="p-2 text-primary"
        >
          <IconArrowUpRight className="size-4" />
        </Link>
      ) : (
        <BookmarkButton file={file} bookmarks={bookmarks} />
      )}
    </li>
  )
}
