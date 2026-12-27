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
import { IconFolder, IconFolderPlus, IconUpload } from '@tabler/icons-react'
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

function Quota({ account }: { account: string }) {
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
      <DialogContent className="max-h-[90dvh] space-y-3 overflow-auto">
        <DialogHeader>
          <DialogTitle>Choose destination</DialogTitle>
          <DialogDescription>
            {files.length
              ? files.length + ' files · ' + formatBytes(files.reduce((n, f) => n + f.size, 0))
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
          <SelectContent>
            {targets.map((t) => (
              <SelectItem key={t.id} value={t.id}>
                {t.name} · {t.slug}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {target && (
          <>
            <Quota account={account} />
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
              {listing.isError || unavailable ? (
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
                    <IconFolder />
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
          disabled={!target || checking || unavailable || !listing.isSuccess || listing.isFetching}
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
  const [chosen, setChosen] = useState<Location>()
  const [pending, setPending] = useState<File[]>()
  const location = account ? { account, prefix } : chosen
  const target = targets.find((t) => t.id === location?.account)
  const path = location?.prefix ?? ''
  function add(files: File[]) {
    if (!files.length) return
    if (target) send(files, target, path)
    else if (!account) setPending(files)
  }
  useEffect(() => {
    if (!context) return
    function drag(e: DragEvent) {
      if (!e.dataTransfer?.types.includes('Files')) return
      e.preventDefault()
      if (e.type === 'drop' && pending === undefined) add(Array.from(e.dataTransfer.files))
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
      {!account && (
        <Button variant="outline" onClick={() => setPending([])}>
          {target ? 'Change destination' : 'Choose destination'}
        </Button>
      )}
      {target && (
        <>
          <span className="max-w-full break-all text-sm">
            {target.name} /{path}
          </span>
          <Quota account={target.id} />
        </>
      )}
      <input
        ref={input}
        type="file"
        hidden
        multiple
        onChange={(e) => {
          add(Array.from(e.target.files ?? []))
          e.target.value = ''
        }}
      />
      <Button
        disabled={!target}
        onClick={() => input.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.stopPropagation()
          e.preventDefault()
          add(Array.from(e.dataTransfer.files))
        }}
      >
        <IconUpload />
        Upload files
      </Button>
      {target?.kind !== 's3_compatible' && (
        <Button
          variant="outline"
          disabled={!target || busy}
          onClick={() => target && create(target, path)}
        >
          <IconFolderPlus />
          Create folder
        </Button>
      )}
      <span className="text-xs text-muted-foreground">
        {context ? 'Drop files here' : 'Drop files on Upload'} · 64 MiB each
      </span>
      {pending && (
        <DriveDestinationPicker
          wsId={wsId}
          targets={targets}
          files={pending}
          initial={chosen}
          close={() => setPending(undefined)}
          confirm={(t, prefix) => {
            setChosen({ account: t.id, prefix })
            if (pending.length) send(pending, t, prefix)
            setPending(undefined)
          }}
        />
      )}
    </>
  )
}
