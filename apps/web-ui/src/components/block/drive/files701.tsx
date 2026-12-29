import {
  Button,
  BusyLabel,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@cloudrive/shared/ui'
import { IconDots } from '@tabler/icons-react'
import { lazy, Suspense, useState } from 'react'
import { toast } from 'sonner'

import type { Action701 } from '@/lib/api/services/files701'
import type { DriveEntry } from '@/lib/api/services/types/s3'

import { entryKey } from '@/lib/api/services/types/s3'

// Offset and cursor pagination can overlap after a provider change.
export function uniqueEntries701<T extends DriveEntry>(entries: T[], prefix: string) {
  const seen = new Set<string>()
  return entries.filter((entry) => {
    const key = entryKey(entry, prefix)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

const Confirmation = lazy(() => import('./files701-confirm'))

export type Directory = { id: string; prefix: string }
export type Request701 = {
  action: Action701
  entries: DriveEntry[]
  target?: Directory
  empty?: boolean
}
type Clipboard701 = { action: 'move' | 'copy'; entries: DriveEntry[] }
export const titles = {
  rename: 'Rename',
  move: 'Move',
  copy: 'Copy',
  shortcut: 'Create shortcut',
  duplicate: 'Duplicate',
  star: 'Star',
  unstar: 'Unstar',
  trash: 'Move to Trash',
  restore: 'Restore',
  delete: 'Delete permanently',
}

export function useFiles701(ws: string, prefix: string) {
  const [scope, setScope] = useState(ws)
  const [request, setRequest] = useState<Request701>()
  const [clipboard, setClipboard] = useState<Clipboard701>()
  if (scope !== ws) {
    setScope(ws)
    setRequest(undefined)
    setClipboard(undefined)
  }
  function prepare(entries: DriveEntry[]) {
    return uniqueEntries701(entries, prefix).map((e) => ({ ...e, prefix: e.prefix ?? prefix }))
  }
  function stage(action: Clipboard701['action'], entries: DriveEntry[]) {
    setClipboard({ action, entries: prepare(entries) })
    toast.info('Open a folder in this account and choose Paste.')
  }
  function ask(action: Action701, entries: DriveEntry[], target?: Directory, empty = false) {
    setRequest({ action, entries: prepare(entries), target, empty })
  }
  return {
    ask,
    stage,
    request,
    clipboard,
    ws,
    clear: () => setClipboard(undefined),
    close: () => setRequest(undefined),
  }
}
export type State = ReturnType<typeof useFiles701>

export function Files701Menu({
  files,
  entry,
  clipboard,
}: {
  files: State
  entry: DriveEntry
  clipboard: boolean
}) {
  return (
    <>
      {clipboard && (
        <>
          <DropdownMenuItem onSelect={() => files.stage('move', [entry])}>Cut</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => files.stage('copy', [entry])}>Copy</DropdownMenuItem>
        </>
      )}
      {(['rename', 'move', 'copy', 'duplicate', 'shortcut', 'trash'] as const).map((action) =>
        action === 'shortcut' && entry.shortcut ? null : (
          <DropdownMenuItem
            key={action}
            className={action === 'trash' ? 'text-destructive' : ''}
            onSelect={() => files.ask(action, [entry])}
          >
            {action === 'copy' ? 'Copy to…' : titles[action]}
          </DropdownMenuItem>
        )
      )}
    </>
  )
}

export function Files701Toolbar({
  files,
  entries,
  account,
  folder,
  clearSelection,
  editable,
  selectLoaded,
}: {
  files: State
  entries: DriveEntry[]
  account: string
  folder: Directory
  clearSelection: () => void
  editable: string[]
  selectLoaded: () => void
}) {
  const clip = files.clipboard
  const same =
    entries.length > 0 &&
    entries.every(
      (e) =>
        e.id &&
        e.provider_slug === 'google_drive' &&
        (!e.read_only || e.shortcut) &&
        !e.unlinked &&
        e.account_id === entries[0].account_id &&
        editable.includes(e.account_id)
    )
  const canPaste = clip && account === clip.entries[0].account_id && editable.includes(account)
  return (
    <>
      {(entries.length > 1 || (same && entries[0].read_only)) && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              size="icon"
              variant="ghost"
              className="core-action"
              aria-label="More selection actions"
            >
              <IconDots />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={selectLoaded}>Select loaded items</DropdownMenuItem>
            {same && (
              <>
                <DropdownMenuItem onSelect={() => files.stage('move', entries)}>
                  Cut
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => files.stage('copy', entries)}>
                  Copy
                </DropdownMenuItem>
                {(
                  ['move', 'copy', 'duplicate', 'shortcut', 'star', 'unstar', 'trash'] as const
                ).map((action) => (
                  <DropdownMenuItem key={action} onSelect={() => files.ask(action, entries)}>
                    {action === 'copy' ? 'Copy to…' : titles[action]}
                  </DropdownMenuItem>
                ))}
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {clip && (
        <>
          <Button
            size="sm"
            variant="outline"
            disabled={!canPaste}
            onClick={() => files.ask(clip.action, clip.entries, folder)}
          >
            Paste ({clip.entries.length})
          </Button>
          {!canPaste && (
            <span className="max-w-48 truncate text-xs">
              Choose a folder in {clip.entries[0].account_name}
            </span>
          )}
          <Button size="sm" variant="ghost" onClick={files.clear}>
            Cancel clipboard
          </Button>
        </>
      )}
      <Files701Panel files={files} clearSelection={clearSelection} />
    </>
  )
}

export function Files701Panel({
  files,
  clearSelection,
}: {
  files: State
  clearSelection?: () => void
}) {
  return files.request ? (
    <Suspense fallback={<BusyLabel>Opening…</BusyLabel>}>
      <Confirmation
        key={files.ws}
        files={files}
        request={files.request}
        clearSelection={clearSelection}
      />
    </Suspense>
  ) : null
}
