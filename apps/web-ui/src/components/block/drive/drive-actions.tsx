import { toastAxiosError } from '@cloudrive/shared/lib'
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@cloudrive/shared/ui'
import { IconDotsVertical, IconFolderPlus } from '@tabler/icons-react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { lazy, Suspense, useState } from 'react'
import { toast } from 'sonner'

import type { DriveAction, DriveEntry } from '@/lib/api/services/types/s3'

import { useSession } from '@/hooks/use-session'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'

import { DriveUploads } from './drive-uploads'
import { useStarred, starredId, syncStars } from './starred-store'

const DrivePreview = lazy(() =>
  import('./drive-preview').then(({ DrivePreview }) => ({ default: DrivePreview }))
)
const ShareDialog = lazy(() =>
  import('./public-links').then(({ ShareDialog }) => ({ default: ShareDialog }))
)

function validName(name: string) {
  return name.trim() && !name.includes('/') && !name.includes('\\') && name !== '.' && name !== '..'
}

export function useDriveActions(wsId: string, prefix = '') {
  const { orgId } = useWorkspaceContext()
  const { data: session } = useSession()
  const members = useQuery(queries.organizations.members.list(orgId, { limit: 100 }))
  const role = members.data?.data.find((m) => m.user_id === session?.user.id)?.role
  const accounts = useQuery(queries.storageAccounts.list(wsId, { offset: 0, limit: 100 }))
  const providers = useQuery(queries.providers.list({ offset: 0, limit: 100 }))
  const readable = (accounts.data?.data ?? []).flatMap((account) => {
    const provider = providers.data?.data.find((p) => p.id === account.provider_id)
    if (!provider?.is_active || account.status !== 'active') return []
    const kind = provider.slug === 'google_drive' ? 'google' : provider.protocol
    if (!['google', 's3_compatible', 'smb', 'mega', 'pcloud', 'local'].includes(kind)) return []
    return [{ id: account.id, name: account.account_email || account.display_name, kind }]
  })
  const targets = role === 'owner' || role === 'admin' ? readable : []
  const star = useMutation(queries.drive.star(wsId))
  const local = useStarred(wsId)
  const mutation = useMutation(queries.drive.execute(wsId, syncStars))
  const run = (request: DriveAction) =>
    mutation.mutate(request, {
      onError: (error) => {
        if (error.name !== 'AbortError') toastAxiosError(error)
      },
      onSuccess: () =>
        toast.success(
          {
            upload: 'File uploaded',
            download: 'Download ready',
            folder: 'Folder created',
            rename: 'Renamed',
            move: 'Moved',
            trash: 'Moved to Trash',
            delete: 'File deleted',
          }[request.action]
        ),
    })
  return { wsId, star, local, readable, targets, run, prefix, busy: mutation.isPending }
}
type Actions = ReturnType<typeof useDriveActions>

export function createDriveFolder({ run, prefix }: Actions, target: Actions['targets'][number]) {
  const name = window.prompt(`New folder in ${target.name} /${prefix}`)
  if (name === null) return
  if (!validName(name)) return toast.error('Enter a folder name without path separators.')
  run({ account: target.id, action: 'folder', key: prefix + name })
}

export function DriveToolbar({ actions, filter = 'all' }: { actions: Actions; filter?: string }) {
  const { targets, prefix, busy } = actions
  const [chosen, setChosen] = useState('')
  const options = targets.filter((t) => filter === 'all' || t.id === filter)
  const target = options.find((t) => t.id === chosen) ?? options[0]
  if (!target) return null
  return (
    <div className="flex flex-wrap items-center gap-2">
      {options.length > 1 ? (
        <Select value={target.id} onValueChange={setChosen}>
          <SelectTrigger
            aria-label="Destination account"
            title={target.name}
            className="w-60 max-w-full min-w-0 rounded-lg [&>span]:block [&>span]:truncate [&>svg]:shrink-0"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="max-w-[calc(100vw-2rem)]">
            {options.map((t) => (
              <SelectItem
                key={t.id}
                value={t.id}
                title={t.name}
                className="[&>span:last-child]:truncate"
              >
                {t.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <span className="max-w-52 truncate text-sm text-muted-foreground">{target.name}</span>
      )}
      <DriveUploads key={actions.wsId} wsId={actions.wsId} target={target} prefix={prefix} />
      {target.kind !== 's3_compatible' && (
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => createDriveFolder(actions, target)}
        >
          <IconFolderPlus />
          Create folder
        </Button>
      )}
      <span className="text-xs text-muted-foreground" role="status">
        {busy ? 'Working…' : 'Drop files on Upload · 64 MiB each'}
      </span>
    </div>
  )
}

export function DriveMenu({
  entry,
  actions,
  entries,
}: {
  entry: DriveEntry
  actions: Actions
  entries: DriveEntry[]
}) {
  const [sharing, setSharing] = useState(false)
  const { targets, run, busy } = actions
  const prefix = entry.prefix ?? actions.prefix
  const editable = targets.some((t) => t.id === entry.account_id)
  const target = actions.readable.find((t) => t.id === entry.account_id)
  const [preview, setPreview] = useState(false)
  const google = target?.kind === 'google'
  const hasTrash = google || target?.kind === 'mega' || target?.kind === 'pcloud'
  const canOrganize = hasTrash || target?.kind === 'local'
  if (!target || ((!editable || !canOrganize) && entry.type === 'folder') || !validName(entry.name))
    return null
  const localKey = starredId(entry.account_id, entry.name, prefix, entry.type)
  const active = google ? entry.starred : actions.local.ids.includes(localKey)
  const base = { id: entry.id || undefined, account: entry.account_id, key: prefix + entry.name }
  const native = google && entry.content_type?.startsWith('application/vnd.google-apps.')
  const pdf =
    native &&
    ['document', 'spreadsheet', 'presentation', 'drawing'].includes(
      entry.content_type?.split('.').pop() ?? ''
    )
  const filename = entry.name + (pdf ? '.pdf' : '')
  const download = () => run({ ...base, action: 'download', filename })
  const previewable = entry.type === 'file'
  function rename() {
    const destination = window.prompt('New name', entry.name)
    if (destination === null || destination === entry.name) return
    if (!validName(destination)) return toast.error('Enter a name without path separators.')
    run({ ...base, action: 'rename', destination })
  }
  function move() {
    const path = window.prompt(
      `Move “${entry.name}” within ${entry.account_name}. Enter an existing folder path, or / for root.`,
      '/' + prefix
    )
    if (!path?.trim()) return
    const destination = path.replace(/^\/+|\/+$/g, '')
    if (destination === prefix.replace(/\/$/, '')) return
    run({ ...base, action: 'move', destination })
  }
  function remove() {
    if (
      window.confirm(
        hasTrash
          ? `Move “${entry.name}” to Trash in ${entry.account_name}?`
          : `Permanently delete “${entry.name}” from ${entry.account_name}? This cannot be undone.`
      )
    )
      run({ ...base, action: hasTrash ? 'trash' : 'delete' })
  }
  return (
    <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            disabled={busy}
            aria-label={`Actions for ${entry.name}`}
          >
            <IconDotsVertical />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {previewable && (
            <DropdownMenuItem onSelect={() => setPreview(true)}>Preview</DropdownMenuItem>
          )}
          {entry.type === 'file' && (!native || pdf) && (
            <DropdownMenuItem onSelect={download}>
              {pdf ? 'Download PDF' : 'Download'}
            </DropdownMenuItem>
          )}
          {editable && (
            <>
              {' '}
              {google && entry.id && entry.type === 'file' && (!native || pdf) && (
                <DropdownMenuItem onSelect={() => setSharing(true)}>Share link</DropdownMenuItem>
              )}
              <DropdownMenuItem
                disabled={actions.star.isPending}
                onSelect={() => {
                  if (!google) return actions.local.toggle(localKey)
                  actions.star.mutate(
                    { ...base, id: entry.id, starred: !active },
                    { onError: toastAxiosError }
                  )
                }}
              >
                {active ? 'Unstar' : 'Star'}
              </DropdownMenuItem>
              {canOrganize && <DropdownMenuItem onSelect={rename}>Rename</DropdownMenuItem>}
              {canOrganize && <DropdownMenuItem onSelect={move}>Move</DropdownMenuItem>}
              <DropdownMenuItem onSelect={remove} className="text-destructive">
                {hasTrash ? 'Move to Trash' : 'Delete permanently'}
              </DropdownMenuItem>
            </>
          )}{' '}
        </DropdownMenuContent>
      </DropdownMenu>
      {preview && previewable && (
        <Suspense fallback={null}>
          <DrivePreview
            entry={entry}
            entries={entries.filter(
              (e) =>
                !e.unlinked &&
                e.type === 'file' &&
                validName(e.name) &&
                actions.readable.some((t) => t.id === e.account_id)
            )}
            wsId={actions.wsId}
            prefix={actions.prefix}
            close={() => setPreview(false)}
            run={run}
          />
        </Suspense>
      )}
      {sharing && (
        <Suspense fallback={null}>
          <ShareDialog
            ws={actions.wsId}
            account={base.account}
            fileKey={base.key}
            fileId={entry.id}
            close={() => setSharing(false)}
          />
        </Suspense>
      )}
    </span>
  )
}
