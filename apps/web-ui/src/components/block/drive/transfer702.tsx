import {
  BusyLabel,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@cloudrive/shared/ui'
import { IconCopy, IconFolderSymlink } from '@tabler/icons-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import type { TransferStatus } from '@/lib/api/dtos/transfer702'
import type { DriveEntry } from '@/lib/api/services/types/s3'

import { useSession } from '@/hooks/use-session'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'
import { transfer702 } from '@/lib/api/queries/transfer702'
import { entryKey } from '@/lib/api/services/types/s3'

import { useDriveActions } from './drive-actions'
import { DriveDestinationPicker } from './drive-destination'

type Props = { wsId: string; prefix: string; entries: DriveEntry[]; clearSelection: () => void }
type Row = {
  entry: DriveEntry
  key: string
  status?: TransferStatus
  cancelled?: boolean
  error?: string
}
type Location = { id: string; name: string; prefix: string }

const pillOutline = 'h-11 rounded-full border-border px-5 font-bold shadow-none sm:h-[42px]'
const pillPrimary =
  'h-11 rounded-full bg-[#0078D4] px-5 font-extrabold text-white shadow-none hover:bg-[#0069BF] sm:h-[42px]'
const pillDestructive =
  'h-11 rounded-full bg-[#c52e3b] px-5 font-extrabold text-white shadow-none hover:bg-[#a32431] sm:h-[42px]'

export function Transfer702(props: Props) {
  return <TransferDialog key={props.wsId} {...props} />
}

function TransferDialog({ wsId, prefix, entries, clearSelection }: Props) {
  const { targets } = useDriveActions(wsId)
  const { orgId } = useWorkspaceContext()
  const { data: session } = useSession()
  const members = useQuery(queries.organizations.members.list(orgId, { limit: 100 }))
  const owner = members.data?.data.some((m) => m.user_id === session?.user.id && m.role === 'owner')
  const [moving, setMoving] = useState(false)
  const [rows, setRows] = useState<Row[]>([])
  const [location, setLocation] = useState<Location>()
  const [phase, setPhase] = useState<
    'closed' | 'pick' | 'review' | 'move' | 'running' | 'finished'
  >('closed')
  const controllers = useRef<AbortController[]>([])
  const busy = useRef(false)
  useEffect(
    () => () => {
      for (const c of controllers.current) c.abort()
    },
    []
  )
  const mutation = useMutation(transfer702(wsId))
  const client = useQueryClient()
  const destinations = targets.filter((t) => !rows.some((r) => r.entry.account_id === t.id))
  const permanent = rows.some((r) => r.entry.provider_slug !== 'google_drive')
  const unsupported = rows.some(
    ({ entry: e }) =>
      e.shortcut ||
      e.unlinked ||
      e.read_only ||
      !e.name.trim() ||
      /[\\/]/.test(e.name) ||
      e.name === '.' ||
      e.name === '..' ||
      (e.type === 'file' && e.content_type?.startsWith('application/vnd.google-apps.'))
  )
  const running = phase === 'running'
  function patch(i: number, changes: Partial<Row>) {
    setRows((prev) => prev.map((r, j) => (i === j ? { ...r, ...changes } : r)))
  }
  function close() {
    if (busy.current) return
    if (phase === 'finished') clearSelection()
    setPhase('closed')
    setLocation(undefined)
    setRows([])
  }
  async function start(move: boolean) {
    if (!location || busy.current || unsupported || !destinations.some((d) => d.id === location.id))
      return
    busy.current = true
    controllers.current = rows.map(() => new AbortController())
    setPhase('running')
    for (const [i, { entry, key }] of rows.entries()) {
      const signal = controllers.current[i].signal
      if (signal.aborted) continue
      try {
        await mutation.mutateAsync({
          account: entry.account_id,
          signal,
          input: {
            key,
            id: entry.provider_slug === 'google_drive' ? entry.id : '',
            folder: entry.type === 'folder',
            target: location.id,
            destination: location.prefix.replace(/\/$/, ''),
            move,
            confirm: move ? key : undefined,
          },
          update: (status) => patch(i, { status }),
        })
      } catch {
        patch(i, { error: 'Could not confirm transfer status. Check both locations.' })
        for (let j = i + 1; j < rows.length; j++)
          patch(j, { error: 'Not started. Previous transfer status unknown.' })
        break
      }
    }
    busy.current = false
    setPhase('finished')
    void client.invalidateQueries({ queryKey: ['drive', wsId] })
    void client.invalidateQueries({ queryKey: ['s3/recent-files', wsId] })
    void client.invalidateQueries({ queryKey: ['storage/accounts', wsId] })
    void client.invalidateQueries({ queryKey: ['storage/accounts/quota'] })
  }
  if (phase === 'closed' && (!targets.length || !entries.length)) return null
  if (phase === 'closed')
    return (
      <>
        {([false, true] as const).map((move) =>
          move && !owner && entries.some((e) => e.provider_slug !== 'google_drive') ? null : (
            <Button
              key={String(move)}
              size="sm"
              variant="ghost"
              onClick={() => {
                setMoving(move)
                setRows(
                  entries.map((entry) => ({ entry, key: (entry.prefix ?? prefix) + entry.name }))
                )
                setPhase('pick')
              }}
            >
              {move ? (
                <>
                  <IconFolderSymlink />
                  Move to
                </>
              ) : (
                <>
                  <IconCopy />
                  Copy to
                </>
              )}
            </Button>
          )
        )}
      </>
    )
  if (phase === 'pick' && destinations.length)
    return (
      <DriveDestinationPicker
        wsId={wsId}
        targets={destinations}
        files={[]}
        initial={{ account: location?.id ?? '', prefix: location?.prefix ?? '' }}
        close={close}
        confirm={(target, p) => {
          setLocation({ id: target.id, name: target.name, prefix: p })
          setPhase('review')
        }}
      />
    )
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <DialogContent
        showCloseButton={!running}
        className="flex max-h-[calc(100dvh-24px)] w-[calc(100%-24px)] flex-col gap-0 overflow-hidden rounded-[20px] p-0 font-nunito sm:rounded-[20px] [&>button]:end-3 [&>button]:top-3 [&>button]:grid [&>button]:size-11 [&>button]:place-items-center"
      >
        <div className="scrollbar-seamless min-h-0 flex-1 overflow-y-auto px-5 pt-5 pb-4 sm:px-6 sm:pt-6">
          <DialogHeader className="mb-0 pe-10 text-start">
            <DialogTitle className="text-[22px] font-black tracking-tight sm:text-2xl">
              {phase === 'move'
                ? 'Confirm move'
                : phase === 'finished'
                  ? 'Transfer results'
                  : moving
                    ? 'Move between accounts'
                    : 'Copy between accounts'}
            </DialogTitle>
            <DialogDescription className="wrap-anywhere text-[15px] font-semibold text-[#526781] dark:text-muted-foreground">
              {location
                ? `To ${location.name} /${location.prefix}`
                : 'Select sources that leave another active account available as a destination.'}
            </DialogDescription>
          </DialogHeader>
          <ul className="scrollbar-seamless mt-4 max-h-[40dvh] min-w-0 divide-y overflow-y-auto rounded-[11px] border border-[#C6D8F0] text-sm dark:border-input">
            {rows.map(({ entry, key, status, cancelled, error }, i) => (
              <li key={entryKey(entry, prefix)} className="space-y-1 p-3 wrap-anywhere">
                <p className="font-medium">
                  {entry.account_name} /{key}
                </p>
                {status && status.count > 1 && (
                  <p>
                    {status.index} / {status.count} · {status.current}
                  </p>
                )}
                {running && status?.state === 'running' && !error && (
                  <div
                    role="progressbar"
                    aria-label={key}
                    aria-valuemin={0}
                    aria-valuemax={status.total || 1}
                    aria-valuenow={status.total ? status.bytes : undefined}
                    className="h-2 overflow-hidden rounded-full bg-[#d6e2ef] dark:bg-muted"
                  >
                    <div
                      className="h-full rounded-full bg-[#0078D4] transition-[width]"
                      style={{
                        width: status.total
                          ? `${Math.min(100, (status.bytes / status.total) * 100)}%`
                          : '0%',
                      }}
                    />
                  </div>
                )}
                {(running || phase === 'finished') && (
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span
                      className={
                        error || status?.state === 'failed'
                          ? 'text-destructive'
                          : 'text-muted-foreground'
                      }
                    >
                      {error ??
                        status?.message ??
                        (cancelled
                          ? status?.state === 'running'
                            ? 'Cancelling…'
                            : 'Cancelled'
                          : status
                            ? 'Transferring…'
                            : 'Queued')}
                    </span>
                    {running && !error && !cancelled && (!status || status.state === 'running') && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-10 rounded-full border-border px-4 font-bold shadow-none max-sm:h-11"
                        aria-label={'Cancel ' + key}
                        onClick={() => {
                          controllers.current[i]?.abort()
                          patch(i, { cancelled: true })
                        }}
                      >
                        Cancel
                      </Button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
          <div className="mt-4">
            {unsupported ? (
              <p role="alert">
                Select writable files or folders. Export native Google files first and exclude
                shortcuts.
              </p>
            ) : phase === 'review' ? (
              <p className="text-sm">
                Conflicting names stop that transfer. Each copy is verified before a move removes
                the source. Folders can contain up to 500 entries. Local destinations accept files
                up to 64 MiB.
              </p>
            ) : phase === 'move' ? (
              <p role="alert" className="text-sm font-medium">
                Move all listed items including folder contents? Google originals go to Trash.{' '}
                {permanent && 'All other originals will be permanently deleted.'}
              </p>
            ) : phase === 'finished' ? (
              <p role="status" className="text-sm">
                {rows.filter((r) => r.status?.state === 'done').length} of {rows.length} verified.
                Check both locations for partial changes after cancellation or failure.
              </p>
            ) : null}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2.5 border-t bg-[#F8FAFD] px-5 py-4 sm:px-6 dark:bg-card">
          {running ? (
            <span role="status">
              <BusyLabel>Transferring and verifying…</BusyLabel>
            </span>
          ) : (
            <>
              <Button type="button" variant="outline" className={pillOutline} onClick={close}>
                {phase === 'finished' ? 'Done' : 'Cancel'}
              </Button>
              {phase === 'review' && !unsupported && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    className={pillOutline}
                    onClick={() => setPhase('pick')}
                  >
                    Change destination
                  </Button>
                  {moving && (owner || !permanent) && (
                    <Button
                      type="button"
                      variant="outline"
                      className={pillOutline}
                      onClick={() => setPhase('move')}
                    >
                      Move…
                    </Button>
                  )}
                  {!moving && (
                    <Button type="button" className={pillPrimary} onClick={() => void start(false)}>
                      Copy
                    </Button>
                  )}
                </>
              )}
              {phase === 'move' && (
                <Button
                  type="button"
                  variant="destructive"
                  className={pillDestructive}
                  onClick={() => void start(true)}
                >
                  Confirm move
                </Button>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
