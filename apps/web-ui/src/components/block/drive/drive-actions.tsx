import { SimpleAlertDialog } from '@cloudrive/shared/block'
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
import {
  IconDotsVertical,
  IconDots,
  IconDownload,
  IconShare,
  IconFolderOpen,
} from '@tabler/icons-react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { lazy, Suspense, useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { toast } from 'sonner'

import type { DriveAction, DriveEntry } from '@/lib/api/services/types/s3'

import { accountBrand } from '@/components/block/storage/storage-source'
import { accountLabels } from '@/components/layout/account-labels'
import { useSession } from '@/hooks/use-session'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { driveItem } from '@/lib/api/models/collection'
import { queries } from '@/lib/api/queries'
import { entryKey } from '@/lib/api/services/types/s3'

import { rememberDestination } from './destination-folder'
import { DriveMoveDialog, DriveRenameDialog } from './drive-entry-dialogs'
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
const AddToCollection = lazy(() =>
  import('../collections/add-to-collection').then((m) => ({ default: m.AddToCollection }))
)
const ShareDialog = lazy(() =>
  import('./public-links').then(({ ShareDialog }) => ({ default: ShareDialog }))
)

const opening = (
  <span className="fixed bottom-3 left-1/2 z-50 flex -translate-x-1/2 rounded-lg border bg-background p-2 text-sm shadow-sm">
    <BusyLabel>Opening…</BusyLabel>
  </span>
)

export function validName(name: string) {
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
  /** Reports the result by itself. The answer tells whether the action succeeded. */
  const run = (request: DriveAction): Promise<boolean> => {
    const result = mutation.mutateAsync(request, {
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
    return result.then(
      () => true,
      () => false
    )
  }
  return {
    role,
    files,
    clipboard701,
    googleProviderId: providers.data?.data.find((p) => p.slug === 'google_drive')?.id,
    accountsLoaded: accounts.isSuccess,
    refreshAccounts: accounts.refetch,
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

export function DriveToolbar({
  actions,
  filter = '',
  context = '',
  variant = 'default',
}: {
  actions: Actions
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
        targets={actions.targets}
        account={filter}
        prefix={actions.prefix}
        context={context}
        variant={variant}
        busy={actions.busy}
        creatingFolder={actions.pendingAction?.action === 'folder'}
        create={(target, prefix, name) =>
          actions.run({ account: target.id, action: 'folder', key: prefix + name })
        }
      />
    </>
  )
}

function downloadFormat(entry: DriveEntry, google: boolean) {
  const native = google && entry.content_type?.startsWith('application/vnd.google-apps.')
  const pdf =
    native &&
    ['document', 'spreadsheet', 'presentation', 'drawing'].includes(
      entry.content_type?.split('.').pop() ?? ''
    )
  const filename = entry.name + (pdf ? '.pdf' : '')
  return { native, pdf, filename }
}

// The provider endpoints handle one file at a time. Let the user pick the exact file.
export function SelectedFileActions({
  entries,
  actions,
}: {
  entries: DriveEntry[]
  actions: Actions
}) {
  const [shareKey, setShareKey] = useState<string>()
  const files = entries.filter((entry) => {
    const target = actions.byAccount.get(entry.account_id)
    if (
      !target ||
      entry.type !== 'file' ||
      entry.unlinked ||
      entry.read_only ||
      entry.shortcut ||
      !validName(entry.name)
    )
      return false
    const { native, pdf } = downloadFormat(entry, target.kind === 'google')
    return !native || pdf
  })
  const shareable = files.filter(
    (entry) =>
      entry.id && actions.targets.some((t) => t.id === entry.account_id && t.kind === 'google')
  )
  const sharing = shareable.find((entry) => entryKey(entry, actions.prefix) === shareKey)
  function picker(
    label: string,
    Icon: typeof IconDownload,
    items: DriveEntry[],
    choose: (entry: DriveEntry) => void
  ) {
    if (!items.length) return null
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="sm" variant="ghost" disabled={actions.busy}>
            <Icon />
            {label}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="max-w-[min(90vw,28rem)]">
          {items.map((entry) => (
            <DropdownMenuItem
              key={entryKey(entry, actions.prefix)}
              onSelect={() => choose(entry)}
              className="wrap-anywhere"
            >
              {entry.account_name} /{entry.prefix ?? actions.prefix}
              {entry.name}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }
  return (
    <>
      {picker('Download', IconDownload, files, (entry) =>
        actions.run({
          action: 'download',
          id: entry.id || undefined,
          account: entry.account_id,
          key: (entry.prefix ?? actions.prefix) + entry.name,
          filename: downloadFormat(
            entry,
            actions.byAccount.get(entry.account_id)?.kind === 'google'
          ).filename,
        })
      )}
      {picker('Share', IconShare, shareable, (entry) =>
        setShareKey(entryKey(entry, actions.prefix))
      )}
      {sharing && (
        <Suspense fallback={opening}>
          <ShareDialog
            ws={actions.wsId}
            account={sharing.account_id}
            fileKey={(sharing.prefix ?? actions.prefix) + sharing.name}
            fileId={sharing.id}
            close={() => setShareKey(undefined)}
          />
        </Suspense>
      )}
    </>
  )
}

export type MenuHandle = { preview: () => void; show: (point?: { x: number; y: number }) => void }
export function DriveMenu({
  tabIndex,
  ref,
  quick,
  horizontal,
  onUnstar,
  toolbar,
  openFolder,
  entry,
  actions,
  entries,
}: {
  tabIndex?: number
  ref?: Ref<MenuHandle>
  quick?: boolean
  horizontal?: boolean
  onUnstar?: () => void
  toolbar?: boolean
  openFolder?: () => void
  entry: DriveEntry
  actions: Actions
  entries: DriveEntry[]
}) {
  const [access703, setAccess703] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [collecting, setCollecting] = useState(false)
  const [toolsOpen, setToolsOpen] = useState(false)
  const { targets, run, busy } = actions
  const prefix = entry.prefix ?? actions.prefix
  const editable = targets.some((t) => t.id === entry.account_id)
  const target = actions.byAccount.get(entry.account_id)
  const [preview, setPreview] = useState(false)
  const [dialog, setDialog] = useState<'rename' | 'move' | 'delete'>()
  const trigger = useRef<HTMLButtonElement>(null)
  const returnFocus = useRef(false)
  // The menu item that opened the dialog is gone, so focus goes to the menu button once it is enabled.
  useEffect(() => {
    if (dialog) returnFocus.current = true
    else if (returnFocus.current && !busy) {
      returnFocus.current = false
      trigger.current?.focus()
    }
  }, [dialog, busy])
  const google = target?.kind === 'google'
  const hasTools = google && !!entry.id && !entry.read_only && !entry.shortcut
  const canOrganize = google || target?.kind === 'local'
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
  const { native, pdf, filename } = downloadFormat(entry, google)
  const download = () => run({ ...base, action: 'download', filename })
  const previewable = entry.type === 'file' && !entry.shortcut
  const closeDialog = () => setDialog(undefined)
  return (
    <span
      className={quick || toolbar ? 'inline-flex shrink-0 items-center gap-1' : undefined}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {toolbar && openFolder && (
        <Button variant="ghost" size="sm" onClick={openFolder}>
          <IconFolderOpen />
          Open
        </Button>
      )}
      {previewable && (!native || pdf) && (toolbar || quick) && (
        <Button
          size="sm"
          variant="ghost"
          tabIndex={tabIndex}
          title={pdf ? 'Download PDF' : 'Download'}
          aria-label={'Download ' + entry.name}
          className={
            toolbar
              ? ''
              : 'core-action hidden @2xl:inline-flex [@media(hover:hover)]:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
          }
          disabled={busy}
          onClick={download}
        >
          <IconDownload />
          {toolbar && 'Download'}
        </Button>
      )}
      {toolbar && editable && google && entry.id && previewable && (!native || pdf) && (
        <Button size="sm" variant="ghost" onClick={() => setSharing(true)}>
          <IconShare />
          Share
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
            ref={trigger}
            variant="ghost"
            size={toolbar ? 'sm' : 'icon'}
            tabIndex={tabIndex}
            className={toolbar || quick ? 'core-action' : 'size-8'}
            title={toolbar ? 'Selection actions' : 'More actions'}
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
            {working ? (
              <Spinner />
            ) : quick || toolbar || horizontal ? (
              <IconDots />
            ) : (
              <IconDotsVertical />
            )}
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
          {editable && (
            <DropdownMenuItem onSelect={() => setCollecting(true)}>
              Add to collection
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
                  if (onUnstar) return onUnstar()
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
                  {canOrganize && (
                    <DropdownMenuItem onSelect={() => setDialog('rename')}>Rename</DropdownMenuItem>
                  )}
                  {canOrganize && (
                    <DropdownMenuItem onSelect={() => setDialog('move')}>Move</DropdownMenuItem>
                  )}
                  <DropdownMenuItem
                    onSelect={() => setDialog('delete')}
                    className="text-destructive"
                  >
                    Delete permanently
                  </DropdownMenuItem>
                </>
              )}
            </>
          )}{' '}
        </DropdownMenuContent>
      </DropdownMenu>
      {dialog === 'rename' && (
        <DriveRenameDialog
          entry={entry}
          save={(destination) => run({ ...base, action: 'rename', destination })}
          close={closeDialog}
        />
      )}
      {dialog === 'move' && (
        <DriveMoveDialog
          wsId={actions.wsId}
          target={target}
          prefix={prefix}
          entry={entry}
          save={(destination) => run({ ...base, action: 'move', destination })}
          close={closeDialog}
        />
      )}
      <SimpleAlertDialog
        open={dialog === 'delete'}
        onOpenChange={(open) => !open && closeDialog()}
        title={`Delete “${entry.name}” permanently?`}
        description={`This deletes it from ${target.name} and cannot be undone.`}
        confirmText="Delete permanently"
        onConfirm={() => void run({ ...base, action: 'delete' })}
      />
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
      {collecting && (
        <Suspense fallback={opening}>
          <AddToCollection
            wsId={actions.wsId}
            item={driveItem(entry, prefix)}
            close={() => setCollecting(false)}
          />
        </Suspense>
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
