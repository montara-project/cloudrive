import { formatBytes } from '@cloudrive/shared/lib'
import {
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@cloudrive/shared/ui'
import {
  IconArrowUp,
  IconChevronRight,
  IconCloud,
  IconFolderOpen,
  IconFolder,
  IconFolderPlus,
  IconUpload,
} from '@tabler/icons-react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import { queries } from '@/lib/api/queries'

import type { Destination } from './upload-queue'

import { isDestinationFolder } from './destination-folder'

type Target = Destination & { kind: string; slug: string }
type Location = { account: string; prefix: string }
export type DestinationProps = Location & {
  wsId: string
  targets: Target[]
  busy: boolean
  create: (target: Target, prefix: string) => void
  context: string
}
type Props = DestinationProps & { send: (files: File[], target: Target, prefix: string) => void }

export function DriveQuota({ account }: { account: string }) {
  const { data } = useQuery({
    ...queries.storageAccounts.quota(account),
    retry: false,
    staleTime: 60000,
    refetchOnWindowFocus: false,
  })
  if (!data?.total_bytes || data.pending || data.unavailable) return null
  return (
    <span className="text-xs text-muted-foreground">
      {formatBytes(Math.max(0, data.total_bytes - data.used_bytes))} free of{' '}
      {formatBytes(data.total_bytes)}
    </span>
  )
}

export function rememberDestination(wsId: string, account: string, prefix: string) {
  try {
    localStorage.setItem('drive:destination:' + wsId, JSON.stringify({ account, prefix }))
  } catch {
    // Preferences are optional when storage is blocked.
  }
}

function suggestion(wsId: string, targets: Target[]): Location {
  try {
    const saved = JSON.parse(localStorage.getItem('drive:destination:' + wsId) ?? 'null')
    if (
      targets.some((t) => t.id === saved?.account) &&
      typeof saved.prefix === 'string' &&
      /^(?:[^/\\]+\/)*$/.test(saved.prefix) &&
      !saved.prefix.split('/').some((s: string) => s === '.' || s === '..')
    )
      return saved
  } catch {
    /* Storage may be disabled. */
  }
  return { account: '', prefix: '' }
}

export function DriveDestinationPicker({
  wsId,
  targets,
  files,
  initial,
  confirm,
  close,
}: {
  wsId: string
  targets: Target[]
  files: File[]
  initial?: Location
  confirm: (target: Target, prefix: string) => void
  close: () => void
}) {
  const [suggested] = useState(() => initial ?? suggestion(wsId, targets))
  const [{ account, prefix }, select] = useState(suggested)
  const target = targets.find((t) => t.id === account)
  // A missing Local folder lists as empty, just like a valid empty directory.
  // Verify stored paths against their parent before offering a write.
  const fromSuggestion =
    !!target && !!prefix && suggested.account === account && suggested.prefix.startsWith(prefix)
  const parent = prefix.slice(0, prefix.lastIndexOf('/', prefix.length - 2) + 1)
  const check = useQuery({
    ...queries.s3.buckets.starredFolder(wsId, account, parent),
    enabled: fromSuggestion,
    refetchOnMount: 'always',
    select: (entries) =>
      entries.some((e) => isDestinationFolder(e, account) && parent + e.name + '/' === prefix),
  })
  const checking = fromSuggestion && check.isFetching
  const unavailable = fromSuggestion && !checking && (!check.isSuccess || !check.data)
  const listing = useInfiniteQuery({
    ...queries.drive.list(wsId, prefix, account),
    enabled: !!target && !unavailable && !checking,
    staleTime: 0,
    refetchOnMount: 'always',
  })
  const partial = listing.data?.pages.some((page) => page.metadata.partial)
  const folders =
    listing.data?.pages.flatMap((page) =>
      page.data.filter((entry) => isDestinationFolder(entry, account))
    ) ?? []
  const segments = prefix.split('/').filter(Boolean)
  const loading = checking || listing.isFetching
  const failed = unavailable || listing.isError || partial
  const ready = !!target && !loading && !failed && listing.isSuccess
  // React Query resets isFetchedAfterMount for each account/path key. Keep
  // the live list during background refresh, but hide cached rows on entry.
  const showLoading = loading && !listing.isFetchedAfterMount && !listing.isFetchingNextPage
  const pathRef = useRef<HTMLElement>(null)
  function navigate(prefix: string) {
    select({ account, prefix })
    pathRef.current?.focus()
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-1rem)] w-[calc(100%-1.5rem)] gap-4 overflow-hidden rounded-xl p-4 sm:p-6 [@media(max-height:450px)]:gap-2 [@media(max-height:450px)]:py-3">
        <DialogHeader className="mb-0 shrink-0 pe-6 text-start">
          <DialogTitle>Choose destination</DialogTitle>
          <DialogDescription className="[@media(max-height:360px)]:sr-only">
            {files.length
              ? files.length +
                (files.length === 1 ? ' file · ' : ' files · ') +
                formatBytes(files.reduce((n, f) => n + f.size, 0))
              : 'Select an account, then open a folder or use the root.'}
          </DialogDescription>
        </DialogHeader>
        <div className="flex shrink-0 flex-col gap-1.5">
          <Select
            value={target?.id ?? ''}
            onValueChange={(account) => select({ account, prefix: '' })}
          >
            <SelectTrigger className="w-full min-w-0" aria-label="Destination account">
              <SelectValue placeholder="Select an account" />
            </SelectTrigger>
            <SelectContent className="max-w-[85vw]">
              {targets.map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  <span
                    title={t.name}
                    className="flex min-w-0 max-w-[min(65vw,24rem)] items-center gap-2"
                  >
                    <IconCloud className="size-4 shrink-0 text-primary" />
                    <span className="truncate">{t.name}</span>
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {target && <DriveQuota account={account} />}
        </div>
        {target && (
          <div className="flex min-h-0 flex-col overflow-hidden rounded-lg border">
            <nav
              ref={pathRef}
              tabIndex={-1}
              aria-label="Destination path"
              className="flex shrink-0 items-center gap-1 border-b bg-muted/50 px-2 py-1 text-sm focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              {prefix && (
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="Up one level"
                  onClick={() => navigate(parent)}
                >
                  <IconArrowUp />
                </Button>
              )}
              <button
                className="flex h-8 shrink-0 items-center gap-2 rounded-md px-2 font-medium enabled:hover:bg-accent"
                aria-current={!prefix ? 'location' : undefined}
                disabled={!prefix}
                onClick={() => navigate('')}
              >
                <IconFolderOpen className="size-4 text-primary" /> Root
              </button>
              {prefix && (
                <>
                  <IconChevronRight className="size-4 shrink-0 text-muted-foreground" />
                  {segments.length > 1 && (
                    <>
                      {segments.length > 2 && <span aria-hidden="true">…</span>}
                      <button
                        className="max-w-[25%] truncate rounded px-1 py-1 hover:bg-accent"
                        title={parent}
                        onClick={() => navigate(parent)}
                      >
                        {segments.at(-2)}
                      </button>
                      <IconChevronRight className="size-4 shrink-0 text-muted-foreground" />
                    </>
                  )}
                  <span
                    aria-current="location"
                    title={prefix}
                    className="min-w-0 flex-1 truncate font-medium"
                  >
                    {segments.at(-1)}
                  </span>
                </>
              )}
            </nav>
            <div
              key={JSON.stringify([account, prefix])}
              className="max-h-64 min-h-0 overflow-y-auto overscroll-contain p-1 text-sm"
              aria-busy={loading}
            >
              {showLoading ? (
                <p role="status" className="py-5 text-center text-muted-foreground">
                  Loading folders…
                </p>
              ) : failed ? (
                <div role="alert" className="flex flex-wrap items-center justify-center gap-2 p-3">
                  <span>Can’t open this location.</span>
                  {prefix && (
                    <Button size="sm" variant="outline" onClick={() => navigate('')}>
                      Back to Root
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void (unavailable ? check.refetch() : listing.refetch())}
                  >
                    Retry
                  </Button>
                </div>
              ) : (
                <>
                  {folders.length ? (
                    folders.map((folder) => (
                      <Button
                        variant="ghost"
                        className="w-full justify-start"
                        key={folder.id || folder.name}
                        title={folder.name}
                        onClick={() => navigate(prefix + folder.name + '/')}
                      >
                        <IconFolder className="shrink-0 text-primary" />
                        <span className="truncate">{folder.name}</span>
                        <IconChevronRight className="ms-auto shrink-0 text-muted-foreground" />
                      </Button>
                    ))
                  ) : (
                    <div
                      role="status"
                      className="flex flex-col items-center gap-1 px-2 py-4 text-center"
                    >
                      <IconFolder className="mb-1 size-6 text-muted-foreground" />
                      <p className="font-medium">
                        {listing.hasNextPage
                          ? 'No writable folders shown yet'
                          : 'No writable subfolders'}
                      </p>
                      <p className="text-muted-foreground">
                        You can select this location
                        {listing.hasNextPage ? ' or load more items.' : '.'}
                      </p>
                    </div>
                  )}
                  {listing.hasNextPage && (
                    <Button
                      variant="ghost"
                      className="w-full text-primary"
                      disabled={loading}
                      onClick={() => void listing.fetchNextPage()}
                    >
                      {loading ? 'Loading…' : 'Load more'}
                    </Button>
                  )}
                </>
              )}
            </div>
          </div>
        )}
        <div className="flex shrink-0 justify-end gap-2 border-t pt-4 max-[350px]:[&>button]:px-2 [@media(max-height:450px)]:pt-2">
          <Button variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button
            disabled={!ready}
            onClick={() => {
              if (!ready) return
              rememberDestination(wsId, account, prefix)
              confirm(target, prefix)
            }}
          >
            {files.length ? 'Confirm and upload' : 'Confirm destination'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

export function DriveDestination({
  wsId,
  targets,
  account,
  prefix,
  busy,
  send,
  create,
  context,
}: Props) {
  const input = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState<'folder' | 'upload' | 'choose' | File[]>()
  const chosen = useRef<Location | null>(null)
  // The dashboard retains a visible destination. Virtual Drive views require
  // explicit confirmation for every action, even after a previous upload.
  const [dashboard, setDashboard] = useState<Location>()
  const location = context ? { account, prefix } : dashboard
  const target = targets.find((t) => t.id === location?.account)
  const path = location?.prefix ?? ''
  const folderTargets = targets.filter((t) => t.kind !== 's3_compatible')
  function add(files: File[]) {
    if (!files.length || pending !== undefined) return
    if (target) send(files, target, path)
    else if (!account) setPending(files)
  }
  useEffect(() => {
    if (!context) return
    function drag(e: DragEvent) {
      if (!e.dataTransfer?.types.includes('Files')) return
      e.preventDefault()
      // A drop on an alias or a sidebar link must never write to the open folder.
      if (
        e.target instanceof Element &&
        (!e.target.closest('#app-main') ||
          e.target.closest('[data-read-only], [role=dialog], dialog'))
      ) {
        e.dataTransfer.dropEffect = 'none'
        return
      }
      if (e.type === 'drop') add(Array.from(e.dataTransfer.files))
    }
    window.addEventListener('dragover', drag)
    window.addEventListener('drop', drag)
    return () => {
      window.removeEventListener('dragover', drag)
      window.removeEventListener('drop', drag)
    }
  })
  if (account && !target) return null
  return (
    <>
      <input
        ref={input}
        type="file"
        hidden
        multiple
        onChange={(e) => {
          const files = Array.from(e.target.files ?? [])
          const location = chosen.current
          chosen.current = null
          if (location) {
            const destination = targets.find((t) => t.id === location.account)
            if (destination && files.length) send(files, destination, location.prefix)
          } else add(files)
          e.target.value = ''
        }}
      />
      {!context && (
        <>
          <Button variant="outline" onClick={() => setPending('choose')}>
            {target ? 'Change destination' : 'Choose destination'}
          </Button>
          {target && (
            <>
              <span className="max-w-full break-all text-sm">
                {target.name} /{path}
              </span>
              <DriveQuota account={target.id} />
            </>
          )}
        </>
      )}
      {folderTargets.length > 0 && target?.kind !== 's3_compatible' && (
        <Button
          size="sm"
          className={context ? 'max-sm:size-8' : ''}
          variant={context ? 'ghost' : 'outline'}
          aria-label={context ? 'New folder' : 'Create folder'}
          title="New folder"
          disabled={busy || (!context && !target)}
          onClick={() => (target ? create(target, path) : setPending('folder'))}
        >
          <IconFolderPlus className="size-4.5 text-primary" />
          {context ? <span className="hidden sm:inline">New folder</span> : 'Create folder'}
        </Button>
      )}
      <Button
        size="sm"
        disabled={!context && !target}
        title="Drop files or upload · 64 MiB each"
        aria-label="Upload files"
        onClick={() => (target ? input.current?.click() : setPending('upload'))}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.stopPropagation()
          e.preventDefault()
          add(Array.from(e.dataTransfer.files))
        }}
      >
        <IconUpload className="size-4" /> Upload
      </Button>
      {!context && (
        <span className="text-xs text-muted-foreground">Drop files on Upload · 64 MiB each</span>
      )}
      {pending && (
        <DriveDestinationPicker
          wsId={wsId}
          initial={dashboard}
          targets={pending === 'folder' ? folderTargets : targets}
          files={typeof pending === 'string' ? [] : pending}
          close={() => setPending(undefined)}
          confirm={(t, path) => {
            if (!context) setDashboard({ account: t.id, prefix: path })
            if (pending === 'folder') create(t, path)
            else if (pending === 'upload') {
              chosen.current = { account: t.id, prefix: path }
              input.current?.click()
            } else if (Array.isArray(pending)) send(pending, t, path)
            setPending(undefined)
          }}
        />
      )}
    </>
  )
}
