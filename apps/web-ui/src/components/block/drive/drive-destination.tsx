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
import { IconCloud, IconFolder, IconFolderPlus, IconUpload } from '@tabler/icons-react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import { queries } from '@/lib/api/queries'

import type { Destination } from './upload-queue'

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
  })
  if (!data?.total_bytes || data.unavailable) return null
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
      entries.some(
        (e) =>
          e.account_id === account &&
          e.type === 'folder' &&
          !e.read_only &&
          !e.unlinked &&
          parent + e.name + '/' === prefix
      ),
  })
  const checking = fromSuggestion && check.isFetching
  const unavailable = fromSuggestion && !checking && (!check.isSuccess || !check.data)
  const listing = useInfiniteQuery({
    ...queries.drive.list(wsId, prefix, account),
    enabled: !!target && !unavailable && !checking,
    refetchOnMount: 'always',
  })
  const partial = listing.data?.pages.some((page) => page.metadata.partial)
  const folders =
    listing.data?.pages.flatMap((p) =>
      p.data.filter(
        (e) =>
          e.account_id === account &&
          e.type === 'folder' &&
          !e.read_only &&
          !e.unlinked &&
          !/[\\/]/.test(e.name) &&
          e.name !== '.' &&
          e.name !== '..'
      )
    ) ?? []
  const segments = prefix.split('/').filter(Boolean)
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <DialogContent className="max-h-[90dvh] grid-cols-[minmax(0,1fr)] overflow-auto">
        <DialogHeader>
          <DialogTitle>Choose destination</DialogTitle>
          <DialogDescription>
            {files.length
              ? files.length +
                (files.length === 1 ? ' file · ' : ' files · ') +
                formatBytes(files.reduce((n, f) => n + f.size, 0))
              : 'Choose a writable account and folder.'}
          </DialogDescription>
        </DialogHeader>
        <Select
          value={target?.id ?? ''}
          onValueChange={(account) => select({ account, prefix: '' })}
        >
          <SelectTrigger className="w-full min-w-0" aria-label="Destination account">
            <SelectValue placeholder="Choose destination" />
          </SelectTrigger>
          <SelectContent className="max-w-[85vw]">
            {targets.map((t) => (
              <SelectItem key={t.id} value={t.id}>
                <span className="flex max-w-[65vw] items-center gap-2">
                  <IconCloud className="size-4 shrink-0 text-primary" />
                  <span className="truncate">{t.name}</span>
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {target && (
          <>
            <DriveQuota account={account} />
            <nav aria-label="Destination path" className="flex flex-wrap gap-1 break-all text-sm">
              <button className="underline" onClick={() => select({ account, prefix: '' })}>
                {target.name}
              </button>{' '}
              /
              {segments.map((name, i) => (
                <span key={i}>
                  <button
                    className="underline"
                    onClick={() =>
                      select({ account, prefix: segments.slice(0, i + 1).join('/') + '/' })
                    }
                  >
                    {name}
                  </button>{' '}
                  /
                </span>
              ))}
            </nav>
            <div className="max-h-52 overflow-auto rounded-lg border p-2">
              {listing.isError || partial || unavailable ? (
                <p role="alert">Cannot open this folder. Choose another destination.</p>
              ) : listing.isLoading || checking ? (
                'Loading folders…'
              ) : !folders.length ? (
                'No folders on loaded pages.'
              ) : (
                folders.map((folder) => (
                  <Button
                    variant="ghost"
                    className="w-full justify-start"
                    key={folder.id || folder.name}
                    onClick={() => select({ account, prefix: prefix + folder.name + '/' })}
                  >
                    <IconFolder className="text-primary" />
                    <span className="truncate">{folder.name}</span>
                  </Button>
                ))
              )}
              {listing.hasNextPage && (
                <Button
                  variant="outline"
                  disabled={listing.isFetching}
                  onClick={() => void listing.fetchNextPage()}
                >
                  Load more
                </Button>
              )}
            </div>
          </>
        )}
        <Button
          disabled={
            !target ||
            checking ||
            unavailable ||
            !listing.isSuccess ||
            listing.isFetching ||
            partial
          }
          onClick={() => {
            if (!target) return
            rememberDestination(wsId, account, prefix)
            confirm(target, prefix)
          }}
        >
          {files.length ? 'Confirm and upload' : 'Confirm destination'}
        </Button>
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
