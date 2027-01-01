import { SimpleAlertDialog } from '@cloudrive/shared/block'
import { toastAxiosError } from '@cloudrive/shared/lib'
import { BusyLabel, Button } from '@cloudrive/shared/ui'
import {
  IconAlertTriangle,
  IconArrowRight,
  IconChevronDown,
  IconCloudUpload,
  IconFolderOpen,
  IconChevronRight,
  IconFolderPlus,
  IconLink,
  IconRefresh,
  IconSortAscending,
  IconSortDescending,
  IconUpload,
} from '@tabler/icons-react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { toast } from 'sonner'

import type { NewCollectionItem } from '@/lib/api/models/collection'
import type { Pool, PoolFile, PoolFileSort } from '@/lib/api/models/pools'

import { PageEmpty, PageLoading } from '@/components/block/common/page-status'
import { distinctLabels } from '@/components/layout/account-labels'
import { poolItem } from '@/lib/api/models/collection'
import { poolQueries, usePoolFileMutations } from '@/lib/api/queries/pools'
import { poolServices } from '@/lib/api/services/pools'

import type { PoolTarget } from './pool-queue'

import { AddToCollection } from '../collections/add-to-collection'
import { Choice, primaryButton } from '../drive/shared-controls'
import { ConnectionDialog } from '../storage/connection-dialog'
import { usePoolSelection } from './pool-batch'
import { PoolBatchBar } from './pool-batch-bar'
import { PoolBatchDialog } from './pool-batch-dialog'
import { PoolMoveDialog, PoolNewFolderDialog, PoolRenameDialog } from './pool-file-dialogs'
import { FileRow, fileColumns } from './pool-file-row'
import { poolPreviewFormat, poolUploadTarget } from './pool-model'
import { isDenied, Notice, poolHeading } from './pool-parts'
import { PoolPreview } from './pool-preview'
import { UploadLinksDialog } from './upload-links-dialog'

type Props = {
  wsId: string
  pool: Pool
  refreshDrive?: () => void
  actions?: HTMLDivElement | null
  overview?: () => void
  folder: string | null
  open: (folder: string | null) => void
  upload: (files: File[], target: PoolTarget) => void
}

type FileDialogState =
  | { kind: 'new-folder' }
  | { kind: 'rename'; file: PoolFile }
  | { kind: 'move'; file: PoolFile }
  | { kind: 'trash'; file: PoolFile }
  | { kind: 'preview'; file: PoolFile }
  | { kind: 'batch'; action: 'move' | 'trash'; files: PoolFile[] }
  | { kind: 'links' }
  | { kind: 'collect'; item: NewCollectionItem }

const sorts = new Map<string, string>([
  ['name', 'Name'],
  ['modified', 'Modified'],
  ['uploaded', 'Latest uploaded'],
] satisfies [PoolFileSort, string][])

export function PoolFiles({
  wsId,
  pool,
  actions,
  overview,
  refreshDrive,
  folder,
  open,
  upload,
}: Props) {
  const input = useRef<HTMLInputElement>(null)
  const [dialog, setDialog] = useState<FileDialogState>()
  const [downloadingId, setDownloadingId] = useState<string | null>(null)
  const [sort, setSort] = useState<PoolFileSort>('name')
  const query = useInfiniteQuery(poolQueries.files(wsId, pool.id, folder ?? undefined, sort))
  const { trashFile } = usePoolFileMutations(wsId, pool.id)
  const denied = isDenied(query.error)
  const pages = denied || query.isRefetchError ? [] : (query.data?.pages ?? [])
  const latest = pages.at(-1)?.metadata
  // A rescan between pages can shift rows, so keep one row per file ID.
  const files = [...new Map(pages.flatMap((p) => p.data).map((file) => [file.id, file])).values()]
  const previewableFiles = files.filter((file) => !file.is_folder)
  const names = distinctLabels(
    pool.members.map((m) => ({
      id: m.account_id,
      display_name: m.display_name,
      account_email: m.email ?? undefined,
    }))
  )
  const emails = new Map(pool.members.map((m) => [m.account_id, m.email]))
  const crumbs = latest?.breadcrumbs ?? []
  const path = crumbs.length ? crumbs : [{ id: pool.folder_id, name: pool.folder_name }]
  const showDriveTitle =
    refreshDrive && pool.name.trim().toLowerCase() !== path[0].name.trim().toLowerCase()
  const currentFolderId = folder ?? pool.folder_id
  const currentFolderName = crumbs.at(-1)?.name ?? pool.folder_name
  const hidden = latest?.accounts.filter((a) => a.status !== 'ok' && a.status !== 'read_only') ?? []
  const disconnected =
    hidden.length === 1 && hidden[0].status === 'disconnected'
      ? names.get(hidden[0].account_id)
      : null
  const uploadable = !!latest && pool.members.some((m) => m.can_upload)
  const selection = usePoolSelection(files, currentFolderId)
  const batch = (action: 'move' | 'trash') =>
    setDialog({ kind: 'batch', action, files: selection.selected })

  const downloadFile = async (file: PoolFile) => {
    if (downloadingId) return
    const { filename } = poolPreviewFormat(file)
    setDownloadingId(file.id)
    try {
      await poolServices.downloadFile(wsId, pool.id, file.id, currentFolderId, filename)
      toast.success('Download ready')
    } catch (error) {
      toastAxiosError(error)
    } finally {
      setDownloadingId(null)
    }
  }

  const buttons = (
    <>
      <Button
        variant="outline"
        title="Upload links"
        className="rounded-full h-10 max-md:h-11 px-3 @max-[25rem]:px-2 font-extrabold border-border shadow-none"
        disabled={!latest}
        onClick={() => setDialog({ kind: 'links' })}
      >
        <IconLink />
        <span className="sr-only @min-[37rem]:not-sr-only">Upload links</span>
      </Button>
      <Button
        variant="outline"
        title="New folder"
        className="rounded-full h-10 max-md:h-11 px-3 @max-[25rem]:px-2 font-extrabold border-border shadow-none"
        disabled={!uploadable}
        onClick={() => setDialog({ kind: 'new-folder' })}
      >
        <IconFolderPlus />
        <span className="sr-only @min-[30rem]:not-sr-only">New folder</span>
      </Button>
      <Button
        variant="primary"
        className={primaryButton + ' px-3'}
        disabled={!uploadable}
        onClick={() => input.current?.click()}
      >
        <IconUpload />
        Upload files
      </Button>
    </>
  )
  return (
    <section aria-label="Pool files" className="@container space-y-3.5">
      {actions && createPortal(buttons, actions)}
      <div className="flex flex-wrap items-center gap-2">
        <nav
          aria-label="Folder path"
          className={
            refreshDrive
              ? 'flex min-w-0 flex-wrap items-center basis-full'
              : 'flex min-w-0 flex-wrap items-center mr-auto'
          }
        >
          {!refreshDrive && <IconFolderOpen className="size-5 shrink-0 text-primary mr-2.5" />}
          {showDriveTitle && (
            <strong className="text-[21px] font-black tracking-tight wrap-anywhere">
              {pool.name}
            </strong>
          )}
          {path.map((crumb, index, all) => (
            <span key={crumb.id} className="flex min-w-0 items-center">
              {(showDriveTitle || index > 0) && (
                <IconChevronRight className="size-4 shrink-0 mx-2.5 text-muted-foreground" />
              )}
              <Button
                variant="ghost"
                size="sm"
                className={
                  (refreshDrive ? 'text-[17px] font-extrabold px-0' : poolHeading) +
                  ' h-auto min-h-8 min-w-0 first:pl-0 pr-1 text-left whitespace-normal wrap-anywhere'
                }
                aria-current={latest && index === all.length - 1 ? 'page' : undefined}
                onClick={() => open(index ? crumb.id : null)}
              >
                {refreshDrive && !showDriveTitle && index === 0 ? pool.name : crumb.name}
              </Button>
            </span>
          ))}
        </nav>
        <Choice
          label="Sort by"
          icon={sort === 'name' ? IconSortAscending : IconSortDescending}
          options={sorts}
          value={sort}
          change={(next) => setSort(next as PoolFileSort)}
        />
        <Button
          variant="ghost"
          size="icon"
          aria-label="Refresh files"
          disabled={query.isFetching}
          className="text-muted-foreground max-md:size-11"
          onClick={async () => {
            await query.refetch()
            refreshDrive?.()
          }}
        >
          <IconRefresh />
        </Button>
        {actions === undefined && (
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">{buttons}</div>
        )}
        <input
          ref={input}
          type="file"
          multiple
          hidden
          aria-label="Files to upload"
          onChange={(e) => {
            const selected = [...(e.target.files ?? [])]
            e.target.value = ''
            if (selected.length)
              upload(selected, poolUploadTarget(wsId, pool, currentFolderId, crumbs))
          }}
        />
        {(!refreshDrive || (!uploadable && latest)) && (
          <p className="flex items-center gap-2.5 text-muted-foreground @min-[37rem]:ml-auto">
            <IconCloudUpload className="size-4 shrink-0" />
            {uploadable || !latest
              ? 'Smart upload picks the account with the most free space.'
              : 'No account in this pool can receive uploads right now.'}
          </p>
        )}
      </div>
      {latest?.partial && (
        <div
          role="alert"
          className="flex flex-wrap gap-x-3 items-center rounded-[10px] bg-amber-500/10 px-4 py-1.5 text-amber-800 dark:text-amber-300"
        >
          <IconAlertTriangle className="size-4 shrink-0" />
          <p className="flex-1 basis-52 font-bold wrap-anywhere">
            {disconnected ? (
              disconnected + ' is disconnected. Files from that account may be missing.'
            ) : (
              <>
                This list may be incomplete.{' '}
                {hidden.length > 0 &&
                  `Could not read ${hidden.map((a) => names.get(a.account_id) ?? 'an account').join(', ')}.`}
              </>
            )}
          </p>
          {refreshDrive && hidden.some((a) => a.status === 'disconnected') && (
            <ConnectionDialog wsId={wsId}>
              <Button variant="ghost" className="font-extrabold text-inherit px-0 max-md:h-11">
                Reconnect <IconArrowRight />
              </Button>
            </ConnectionDialog>
          )}
          {overview && (
            <Button
              variant="ghost"
              className="font-extrabold text-inherit h-8 px-0"
              onClick={overview}
            >
              View {hidden.length > 1 ? 'accounts' : 'account'} in Overview <IconArrowRight />
            </Button>
          )}
        </div>
      )}
      {files.length > 0 && (
        <div className="rounded-[15px] border">
          {uploadable && (
            <PoolBatchBar
              selection={selection}
              total={files.length}
              move={() => batch('move')}
              trash={() => batch('trash')}
            />
          )}
          <div
            aria-hidden="true"
            className={
              fileColumns +
              (uploadable ? ' top-11' : ' top-0 rounded-t-[14px]') +
              ' sticky z-10 hidden border-b bg-[#f6f9fd] dark:bg-muted min-h-10 text-[13px] font-bold text-muted-foreground @min-[37rem]:grid'
            }
          >
            <span>Name</span>
            <span>Owner</span>
            <span>Access</span>
            <span>{sort === 'uploaded' ? 'Uploaded' : 'Modified'}</span>
            <span className="text-right">Size</span>
          </div>
          <ul className="divide-y">
            {files.map((file) => {
              const item = poolItem(file)
              return (
                <FileRow
                  key={file.id}
                  file={file}
                  showUploaded={sort === 'uploaded'}
                  names={names}
                  emails={emails}
                  downloading={downloadingId === file.id}
                  canWrite={uploadable}
                  selected={selection.has(file.id)}
                  onSelect={(range) => selection.toggle(file.id, range)}
                  open={() => open(file.id)}
                  onPreview={() => setDialog({ kind: 'preview', file })}
                  onDownload={() => void downloadFile(file)}
                  onRename={() => setDialog({ kind: 'rename', file })}
                  onMove={() => setDialog({ kind: 'move', file })}
                  onTrash={() => setDialog({ kind: 'trash', file })}
                  onCollect={item && (() => setDialog({ kind: 'collect', item }))}
                />
              )
            })}
          </ul>
          <div className="flex items-center justify-between min-h-12 border-t px-4 text-muted-foreground">
            {files.length} {files.length === 1 ? 'item' : 'items'} shown
            {query.hasNextPage && !query.isError && (
              <Button
                variant="ghost"
                className="text-primary font-extrabold px-0"
                disabled={query.isFetching}
                onClick={() => void query.fetchNextPage()}
              >
                Load more <IconChevronDown />
              </Button>
            )}
          </div>
        </div>
      )}
      {query.isFetching && !query.isRefetching ? (
        files.length ? (
          <BusyLabel>Loading files…</BusyLabel>
        ) : (
          <PageLoading label="Loading files…" size="section" />
        )
      ) : query.isError ? (
        <Notice
          size={files.length ? undefined : 'section'}
          error={query.error}
          retry={() =>
            void (query.isFetchNextPageError && !denied ? query.fetchNextPage() : query.refetch())
          }
        />
      ) : (
        !files.length && (
          <PageEmpty message={latest?.partial ? 'No readable files.' : 'This folder is empty.'} />
        )
      )}

      {dialog?.kind === 'new-folder' && (
        <PoolNewFolderDialog
          wsId={wsId}
          poolId={pool.id}
          folderId={currentFolderId}
          folderName={currentFolderName}
          close={() => setDialog(undefined)}
        />
      )}
      {dialog?.kind === 'rename' && (
        <PoolRenameDialog
          wsId={wsId}
          poolId={pool.id}
          folderId={currentFolderId}
          file={dialog.file}
          close={() => setDialog(undefined)}
        />
      )}
      {dialog?.kind === 'move' && (
        <PoolMoveDialog
          wsId={wsId}
          pool={pool}
          sourceFolderId={currentFolderId}
          file={dialog.file}
          close={() => setDialog(undefined)}
        />
      )}
      {dialog?.kind === 'batch' && (
        <PoolBatchDialog
          wsId={wsId}
          pool={pool}
          action={dialog.action}
          sourceFolderId={currentFolderId}
          files={dialog.files}
          close={() => setDialog(undefined)}
        />
      )}
      {dialog?.kind === 'links' && (
        <UploadLinksDialog
          wsId={wsId}
          poolId={pool.id}
          folderId={currentFolderId}
          folderName={currentFolderName}
          canCreate={uploadable}
          close={() => setDialog(undefined)}
        />
      )}
      {dialog?.kind === 'collect' && (
        <AddToCollection wsId={wsId} item={dialog.item} close={() => setDialog(undefined)} />
      )}
      {dialog?.kind === 'preview' && (
        <PoolPreview
          wsId={wsId}
          poolId={pool.id}
          folderId={currentFolderId}
          entry={dialog.file}
          entries={previewableFiles}
          downloadingId={downloadingId}
          onDownload={(file) => void downloadFile(file)}
          close={() => setDialog(undefined)}
        />
      )}
      <SimpleAlertDialog
        title={`Move “${dialog?.kind === 'trash' ? dialog.file.name : ''}” to Trash?`}
        description="This moves the item to Google Drive Trash. You can restore it from Google Drive."
        open={dialog?.kind === 'trash'}
        onOpenChange={(isOpen) => !isOpen && setDialog(undefined)}
        confirmText="Move to Trash"
        onConfirm={() => {
          if (dialog?.kind !== 'trash') return
          const target = dialog.file
          trashFile.mutate(
            { fileId: target.id, body: { folder_id: currentFolderId, confirm: target.id } },
            {
              onSuccess: () => {
                toast.success('Moved to Trash')
                setDialog(undefined)
              },
              onError: toastAxiosError,
            }
          )
        }}
      />
    </section>
  )
}
