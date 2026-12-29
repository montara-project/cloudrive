import { toastAxiosError } from '@cloudrive/shared/lib'
import {
  Button,
  Spinner,
  BusyLabel,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@cloudrive/shared/ui'
import { IconDotsVertical, IconDots, IconEye, IconFolderOpen } from '@tabler/icons-react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { lazy, Suspense, useState, useImperativeHandle, type Ref } from 'react'
import { toast } from 'sonner'

import type { DriveAction, DriveEntry } from '@/lib/api/services/types/s3'

import { accountBrand } from '@/components/block/storage/storage-source'
import { accountLabels } from '@/components/layout/account-labels'
import { useSession } from '@/hooks/use-session'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'

import { rememberDestination } from './drive-destination'
import { DriveUploads } from './drive-uploads'
import { Files701Panel, Files701Menu, useFiles701 } from './files701'
import { useStarred, starredId, syncStars } from './starred-store'
import { Tools704 } from './tools704'

const Access703 = lazy(() =>
  import('./access703').then(({ Access703 }) => ({ default: Access703 }))
)
const DrivePreview = lazy(() =>
  import('./drive-preview').then(({ DrivePreview }) => ({ default: DrivePreview }))
)
const ShareDialog = lazy(() =>
  import('./public-links').then(({ ShareDialog }) => ({ default: ShareDialog }))
)

const opening = (
  <span className="fixed bottom-3 left-1/2 z-50 flex -translate-x-1/2 rounded-lg border bg-background p-2 text-sm shadow-sm">
    <BusyLabel>Opening…</BusyLabel>
  </span>
)

function validName(name: string) {
  return name.trim() && !name.includes('/') && !name.includes('\\') && name !== '.' && name !== '..'
}

export function useDriveActions(wsId: string, prefix = '', clipboard701 = false) {
  const files = useFiles701(wsId, prefix)
  const { orgId } = useWorkspaceContext()
  const { data: session } = useSession()
  const members = useQuery(queries.organizations.members.list(orgId, { limit: 100 }))
  const role = members.data?.data.find((m) => m.user_id === session?.user.id)?.role
  const accounts = useQuery(queries.storageAccounts.all(wsId))
  const providers = useQuery(queries.providers.list({ offset: 0, limit: 100 }))
  const names = accountLabels(accounts.data?.data ?? [], providers.data?.data)
  const readable = (accounts.data?.data ?? []).flatMap((account) => {
    const provider = providers.data?.data.find((p) => p.id === account.provider_id)
    if (!provider?.is_active || account.status !== 'active') return []
    const kind = provider.slug === 'google_drive' ? 'google' : provider.protocol
    if (!['google', 's3_compatible', 'smb', 'local'].includes(kind)) return []
    return [
      {
        slug: provider.slug,
        brand: accountBrand(account, provider.slug, provider.protocol),
        provider: provider.name,
        id: account.id,
        name: names.get(account.id)!,
        kind,
      },
    ]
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
      onSuccess: () => {
        if (request.action === 'folder')
          rememberDestination(
            wsId,
            request.account,
            request.key.slice(0, request.key.lastIndexOf('/') + 1)
          )
        toast.success(
          {
            restore: 'Restored',
            upload: 'File uploaded',
            download: 'Download ready',
            folder: 'Folder created',
            rename: 'Renamed',
            move: 'Moved',
            trash: 'Moved to Trash',
            delete: 'File deleted',
          }[request.action]
        )
      },
    })
  return {
    role,
    files,
    clipboard701,
    accountsLoaded: accounts.isSuccess,
    accounts: accounts.data?.data ?? [],
    names,
    byAccount: new Map(readable.map((t) => [t.id, t])),
    wsId,
    star,
    local,
    readable,
    targets,
    run,
    prefix,
    busy: mutation.isPending,
    pendingAction: mutation.isPending ? mutation.variables : undefined,
  }
}
type Actions = ReturnType<typeof useDriveActions>

export function createDriveFolder(
  { run, prefix }: Actions,
  target: Pick<Actions['targets'][number], 'id' | 'name'>
) {
  const name = window.prompt(`New folder in ${target.name} /${prefix}`)
  if (name === null) return
  if (!validName(name)) return toast.error('Enter a folder name without path separators.')
  run({ account: target.id, action: 'folder', key: prefix + name })
}

export function DriveToolbar({
  actions,
  queueHost,
  filter = '',
  context = '',
  variant = 'default',
}: {
  actions: Actions
  queueHost?: HTMLDivElement | null
  filter?: string
  context?: string
  variant?: 'default' | 'hero'
}) {
  if (!actions.targets.length) return null
  return (
    <>
      {!actions.clipboard701 && <Files701Panel files={actions.files} />}
      <DriveUploads
        key={actions.wsId}
        wsId={actions.wsId}
        queueHost={queueHost}
        targets={actions.targets}
        account={filter}
        prefix={actions.prefix}
        context={context}
        variant={variant}
        busy={actions.busy}
        creatingFolder={actions.pendingAction?.action === 'folder'}
        create={(target, prefix) => createDriveFolder({ ...actions, prefix }, target)}
      />
    </>
  )
}

export type MenuHandle = { preview: () => void; show: (point?: { x: number; y: number }) => void }
export function DriveMenu({
  tabIndex,
  ref,
  horizontal,
  toolbar,
  openFolder,
  entry,
  actions,
  entries,
}: {
  tabIndex?: number
  ref?: Ref<MenuHandle>
  horizontal?: boolean
  toolbar?: boolean
  openFolder?: () => void
  entry: DriveEntry
  actions: Actions
  entries: DriveEntry[]
}) {
  const [access703, setAccess703] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [toolsOpen, setToolsOpen] = useState(false)
  const { targets, run, busy } = actions
  const prefix = entry.prefix ?? actions.prefix
  const editable = targets.some((t) => t.id === entry.account_id)
  const target = actions.byAccount.get(entry.account_id)
  const [preview, setPreview] = useState(false)
  const google = target?.kind === 'google'
  const hasTools = google && !!entry.id && !entry.read_only && !entry.shortcut
  const hasTrash = google
  const canOrganize = hasTrash || target?.kind === 'local'
  const [open, setOpen] = useState(false)
  const [point, setPoint] = useState<{ x: number; y: number }>()
  useImperativeHandle(ref, () => ({
    preview: () => setPreview(true),
    show: (position) => {
      if (!busy) {
        setPoint(position)
        setOpen(true)
      }
    },
  }))
  if (
    (entry.read_only && !(entry.shortcut && editable && actions.clipboard701)) ||
    (entry.shortcut && !editable && !openFolder) ||
    entry.unlinked ||
    !target ||
    (!openFolder && !hasTools && (!editable || !canOrganize) && entry.type === 'folder') ||
    !validName(entry.name)
  )
    return null
  const localKey = starredId(entry.account_id, entry.name, prefix, entry.type)
  const active = google ? entry.starred : actions.local.ids.includes(localKey)
  const base = { id: entry.id || undefined, account: entry.account_id, key: prefix + entry.name }
  const working =
    actions.pendingAction?.account === base.account &&
    actions.pendingAction.key === base.key &&
    (!base.id || actions.pendingAction.id === base.id)
  const native = google && entry.content_type?.startsWith('application/vnd.google-apps.')
  const pdf =
    native &&
    ['document', 'spreadsheet', 'presentation', 'drawing'].includes(
      entry.content_type?.split('.').pop() ?? ''
    )
  const filename = entry.name + (pdf ? '.pdf' : '')
  const download = () => run({ ...base, action: 'download', filename })
  const previewable = entry.type === 'file' && !entry.shortcut
  function rename() {
    const destination = window.prompt('New name', entry.name)
    if (destination === null || destination === entry.name) return
    if (!validName(destination)) return toast.error('Enter a name without path separators.')
    run({ ...base, action: 'rename', destination })
  }
  function move() {
    const path = window.prompt(
      `Move “${entry.name}” within ${target?.name ?? entry.account_name}. Enter an existing folder path, or / for root.`,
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
          ? `Move “${entry.name}” to Trash in ${target?.name ?? entry.account_name}?`
          : `Permanently delete “${entry.name}” from ${target?.name ?? entry.account_name}? This cannot be undone.`
      )
    )
      run({ ...base, action: hasTrash ? 'trash' : 'delete' })
  }
  return (
    <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      {toolbar && (
        <Button
          size="sm"
          variant="ghost"
          className="hidden lg:inline-flex"
          onClick={openFolder ?? (() => setPreview(true))}
        >
          {openFolder ? <IconFolderOpen /> : <IconEye />}
          {openFolder ? 'Open' : 'Preview'}
        </Button>
      )}
      <DropdownMenu
        open={open}
        onOpenChange={(value) => {
          setOpen(value)
          setPoint(undefined)
        }}
      >
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size={toolbar ? 'sm' : 'icon'}
            tabIndex={tabIndex}
            className={toolbar ? 'hidden sm:inline-flex' : 'size-8'}
            style={
              point
                ? {
                    position: 'fixed',
                    left: point.x,
                    top: point.y,
                    width: 1,
                    height: 1,
                    opacity: 0,
                  }
                : undefined
            }
            disabled={busy}
            aria-busy={working}
            aria-label={toolbar ? 'Selection actions' : `Actions for ${entry.name}`}
          >
            {working ? <Spinner /> : horizontal ? <IconDots /> : <IconDotsVertical />}
            {toolbar && 'Actions'}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align={point ? 'start' : 'end'}>
          {openFolder && <DropdownMenuItem onSelect={openFolder}>Open folder</DropdownMenuItem>}
          {previewable && (
            <DropdownMenuItem onSelect={() => setPreview(true)}>Preview</DropdownMenuItem>
          )}
          {previewable && (!native || pdf) && (
            <DropdownMenuItem onSelect={download}>
              {pdf ? 'Download PDF' : 'Download'}
            </DropdownMenuItem>
          )}
          {editable && hasTools && (
            <DropdownMenuItem onSelect={() => setAccess703(true)}>Google access</DropdownMenuItem>
          )}
          {hasTools && (
            <DropdownMenuItem onSelect={() => setToolsOpen(true)}>
              Google Drive tools
            </DropdownMenuItem>
          )}
          {editable && (canOrganize || previewable) && (
            <>
              {' '}
              {google &&
                !entry.shortcut &&
                entry.id &&
                entry.type === 'file' &&
                (!native || pdf) && (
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
              {google ? (
                <Files701Menu
                  files={actions.files}
                  entry={entry}
                  clipboard={actions.clipboard701}
                />
              ) : (
                <>
                  {canOrganize && <DropdownMenuItem onSelect={rename}>Rename</DropdownMenuItem>}
                  {canOrganize && <DropdownMenuItem onSelect={move}>Move</DropdownMenuItem>}
                  <DropdownMenuItem onSelect={remove} className="text-destructive">
                    {hasTrash ? 'Move to Trash' : 'Delete permanently'}
                  </DropdownMenuItem>
                </>
              )}
            </>
          )}{' '}
        </DropdownMenuContent>
      </DropdownMenu>
      {editable && hasTools && access703 && (
        <Suspense fallback={opening}>
          <Access703
            wsId={actions.wsId}
            account={entry.account_id}
            id={entry.id}
            open={access703}
            onOpenChange={setAccess703}
          />
        </Suspense>
      )}
      {hasTools && toolsOpen && (
        <Tools704
          wsId={actions.wsId}
          entry={entry}
          editable={editable}
          open={toolsOpen}
          onOpenChange={setToolsOpen}
        />
      )}
      {preview && previewable && (
        <Suspense fallback={opening}>
          <DrivePreview
            byAccount={actions.byAccount}
            pendingAction={actions.pendingAction}
            entry={entry}
            entries={entries.filter(
              (e) =>
                !e.read_only &&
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
        <Suspense fallback={opening}>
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
