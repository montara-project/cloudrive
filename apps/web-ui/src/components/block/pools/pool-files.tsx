import { SimpleAlertDialog } from '@cloudrive/shared/block'
import { formatBytes, toastAxiosError } from '@cloudrive/shared/lib'
import {
  BusyLabel,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Spinner,
} from '@cloudrive/shared/ui'
import {
  IconChevronRight,
  IconDotsVertical,
  IconDownload,
  IconExternalLink,
  IconEye,
  IconFolder,
  IconFolderPlus,
  IconFolderShare,
  IconPencil,
  IconRefresh,
  IconTrash,
  IconUpload,
} from '@tabler/icons-react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { toast } from 'sonner'

import type { Pool, PoolFile } from '@/lib/api/models/pools'

import { poolQueries, usePoolFileMutations } from '@/lib/api/queries/pools'
import { poolServices } from '@/lib/api/services/pools'

import type { PoolTarget } from './pool-queue'

import FileIcon from '../dashboard/file-icon'
import { PoolMoveDialog, PoolNewFolderDialog, PoolRenameDialog } from './pool-file-dialogs'
import { accountLabel, poolDriveUrl, poolPreviewFormat } from './pool-model'
import { isDenied, Notice } from './pool-parts'
import { PoolPreview } from './pool-preview'

type Props = {
  wsId: string
  pool: Pool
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

export function PoolFiles({ wsId, pool, folder, open, upload }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const [dialog, setDialog] = useState<FileDialogState>()
  const [downloadingId, setDownloadingId] = useState<string | null>(null)
  const query = useInfiniteQuery(poolQueries.files(wsId, pool.id, folder ?? undefined))
  const { trashFile } = usePoolFileMutations(wsId, pool.id)
  const denied = isDenied(query.error)
  const pages = denied || query.isRefetchError ? [] : (query.data?.pages ?? [])
  const latest = pages.at(-1)?.metadata
  // A rescan between pages can shift rows, so keep one row per file ID.
  const files = [...new Map(pages.flatMap((p) => p.data).map((file) => [file.id, file])).values()]
  const previewableFiles = files.filter((file) => !file.is_folder)
  const names = new Map(pool.members.map((m) => [m.account_id, accountLabel(m)]))
  const crumbs = latest?.breadcrumbs ?? []
  const currentFolderId = folder ?? pool.folder_id
  const currentFolderName = crumbs.at(-1)?.name ?? pool.folder_name
  const hidden = latest?.accounts.filter((a) => a.status !== 'ok' && a.status !== 'read_only') ?? []
  const uploadable = !!latest && pool.members.some((m) => m.can_upload)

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

  return (
    <section aria-label="Pool files" className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <nav aria-label="Folder path" className="mr-auto flex min-w-0 flex-wrap items-center">
          {(crumbs.length ? crumbs : [{ id: pool.folder_id, name: pool.folder_name }]).map(
            (crumb, index, all) => (
              <span key={crumb.id} className="flex min-w-0 items-center">
                {index > 0 && <IconChevronRight className="size-4 shrink-0" />}
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-auto min-h-9 min-w-0 text-left whitespace-normal wrap-anywhere"
                  aria-current={latest && index === all.length - 1 ? 'page' : undefined}
                  onClick={() => open(index ? crumb.id : null)}
                >
                  {crumb.name}
                </Button>
              </span>
            )
          )}
        </nav>
        <Button
          variant="outline"
          size="icon"
          aria-label="Refresh files"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          <IconRefresh />
        </Button>
        <Button
          variant="outline"
          disabled={!uploadable}
          onClick={() => setDialog({ kind: 'new-folder' })}
        >
          <IconFolderPlus />
          New folder
        </Button>
        <Button variant="primary" disabled={!uploadable} onClick={() => input.current?.click()}>
          <IconUpload />
          Upload files
        </Button>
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
              upload(selected, {
                poolId: pool.id,
                folder: folder ?? undefined,
                place: [pool.name, ...crumbs.slice(1).map((c) => c.name)].join(' / '),
              })
          }}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        {uploadable || !latest
          ? 'Each upload goes to the account with the most free space. Existing files are never replaced.'
          : 'No account in this pool can receive uploads right now. Check Overview.'}
      </p>
      {latest?.partial && (
        <p role="alert" className="rounded-lg border p-3 wrap-anywhere">
          This list may be incomplete.{' '}
          {hidden.length > 0 &&
            `Could not read ${hidden.map((a) => names.get(a.account_id) ?? 'an account').join(', ')}.`}
        </p>
      )}
      {files.length > 0 && (
        <ul className="divide-y rounded-xl border">
          {files.map((file) => (
            <FileRow
              key={file.id}
              file={file}
              names={names}
              downloading={downloadingId === file.id}
              canWrite={uploadable}
              open={() => open(file.id)}
              onPreview={() => setDialog({ kind: 'preview', file })}
              onDownload={() => void downloadFile(file)}
              onRename={() => setDialog({ kind: 'rename', file })}
              onMove={() => setDialog({ kind: 'move', file })}
              onTrash={() => setDialog({ kind: 'trash', file })}
            />
          ))}
        </ul>
      )}
      {query.isFetching && !query.isRefetching ? (
        <BusyLabel>Loading files…</BusyLabel>
      ) : query.isError ? (
        <Notice
          error={query.error}
          retry={() =>
            void (query.isFetchNextPageError && !denied ? query.fetchNextPage() : query.refetch())
          }
        />
      ) : query.hasNextPage ? (
        <Button variant="outline" onClick={() => void query.fetchNextPage()}>
          Load more
        </Button>
      ) : (
        !files.length && <p>{latest?.partial ? 'No readable files.' : 'This folder is empty.'}</p>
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

type RowProps = {
  file: PoolFile
  names: Map<string, string>
  downloading: boolean
  canWrite: boolean
  open: () => void
  onPreview: () => void
  onDownload: () => void
  onRename: () => void
  onMove: () => void
  onTrash: () => void
}

function FileRow({
  file,
  names,
  downloading,
  canWrite,
  open,
  onPreview,
  onDownload,
  onRename,
  onMove,
  onTrash,
}: RowProps) {
  const owner = file.owner
    ? (file.owner.account_id && names.get(file.owner.account_id)) ||
      file.owner.email ||
      file.owner.name
    : 'Unknown'
  const access = file.account_ids.map((id) => names.get(id)).filter(Boolean)
  const canDownload = !file.is_folder && poolPreviewFormat(file).download

  return (
    <li
      data-pool-file={file.id}
      className="grid min-w-0 gap-x-4 gap-y-1 p-3 @2xl:grid-cols-[2fr_1.4fr_auto_auto] @2xl:items-center"
    >
      {file.is_folder ? (
        <button
          type="button"
          aria-label={`Open folder ${file.name}`}
          onClick={open}
          className="flex min-h-11 min-w-0 cursor-pointer items-center gap-3 text-left font-medium hover:text-primary focus-visible:ring-2"
        >
          <IconFolder className="size-6 shrink-0 text-primary" />
          <span className="min-w-0 wrap-anywhere">{file.name}</span>
        </button>
      ) : (
        <button
          type="button"
          aria-label={`Preview ${file.name}`}
          onClick={onPreview}
          className="flex min-h-11 min-w-0 cursor-pointer items-center gap-3 text-left font-medium hover:text-primary focus-visible:ring-2"
        >
          <FileIcon fileName={file.name} contentType={file.mime_type} />
          <span className="min-w-0 wrap-anywhere">{file.name}</span>
        </button>
      )}
      <div className="min-w-0 text-xs text-muted-foreground wrap-anywhere">
        <p>Owner: {owner}</p>
        <details>
          <summary className="cursor-pointer py-0.5">
            Visible to {access.length} {access.length === 1 ? 'account' : 'accounts'}
          </summary>
          {access.join(', ')}
        </details>
      </div>
      <p className="text-xs text-muted-foreground @2xl:text-right">
        {file.is_folder
          ? 'Folder'
          : file.size_bytes === null
            ? 'Google file'
            : formatBytes(file.size_bytes)}
        {file.modified_at && ` · ${new Date(file.modified_at).toLocaleDateString()}`}
      </p>
      <div className="flex items-center justify-end gap-1">
        {!file.is_folder && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-9"
            aria-label={`Preview ${file.name}`}
            onClick={onPreview}
          >
            <IconEye className="size-4" />
          </Button>
        )}
        {canDownload && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-9"
            disabled={downloading}
            aria-label={`Download ${file.name}`}
            onClick={onDownload}
          >
            {downloading ? <Spinner /> : <IconDownload className="size-4" />}
          </Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-9"
              aria-label={`Actions for ${file.name}`}
            >
              <IconDotsVertical className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {!file.is_folder && (
              <DropdownMenuItem onSelect={onPreview}>
                <IconEye className="size-4" />
                Preview
              </DropdownMenuItem>
            )}
            {canDownload && (
              <DropdownMenuItem disabled={downloading} onSelect={onDownload}>
                <IconDownload className="size-4" />
                Download
              </DropdownMenuItem>
            )}
            <DropdownMenuItem asChild>
              <a href={poolDriveUrl(file.id)} target="_blank" rel="noopener noreferrer">
                <IconExternalLink className="size-4" />
                Open in Google Drive
              </a>
            </DropdownMenuItem>
            {canWrite && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={onRename}>
                  <IconPencil className="size-4" />
                  Rename
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={onMove}>
                  <IconFolderShare className="size-4" />
                  Move
                </DropdownMenuItem>
                <DropdownMenuItem variant="destructive" onSelect={onTrash}>
                  <IconTrash className="size-4" />
                  Move to Trash
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </li>
  )
}
