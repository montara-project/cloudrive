import { SimpleAlertDialog } from '@cloudrive/shared/block'
import { formatBytes, toastAxiosError } from '@cloudrive/shared/lib'
import { Button, LoadingRows, Spinner } from '@cloudrive/shared/ui'
import {
  IconCloudUpload,
  IconDownload,
  IconFolder,
  IconFolderOpen,
  IconRefresh,
  IconTrash,
  IconUpload,
} from '@tabler/icons-react'
import { useInfiniteQuery, useMutation } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import type { VirtualEntry, VirtualPool } from '@/lib/api/models/virtual-pools'

import { useVirtualPoolMutations, virtualPoolQueries } from '@/lib/api/queries/virtual-pools'
import { virtualPoolServices } from '@/lib/api/services/virtual-pools'

import FileIcon from '../dashboard/file-icon'
import { primaryButton, SharedEmpty } from '../drive/shared-controls'
import { usePoolUploads } from '../pools/pool-upload-context'
import { MAX_UPLOAD_NOTE } from './model'
import { NewFolderButton, PrefixPath } from './prefix-path'
import { VirtualPreview } from './preview'
import { Problem } from './problem'

const columns =
  'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-4 @2xl:grid-cols-[minmax(0,1fr)_8rem_6rem_4.5rem] @2xl:pointer-coarse:grid-cols-[minmax(0,1fr)_8rem_6rem_6rem]'
const day = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

export function VirtualFiles({
  wsId,
  pool,
  prefix,
  open,
}: {
  wsId: string
  pool: VirtualPool
  prefix: string
  open: (prefix: string) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [deleting, setDeleting] = useState<VirtualEntry>()
  const [previewing, setPreviewing] = useState<VirtualEntry>()
  const { virtual } = usePoolUploads()
  const { removeFile } = useVirtualPoolMutations(wsId)
  const listing = useInfiniteQuery(virtualPoolQueries.files(wsId, pool.id, prefix))
  const download = useMutation({
    retry: false,
    mutationFn: (entry: VirtualEntry) =>
      virtualPoolServices.download(wsId, pool.id, entry.key, entry.name),
    onSuccess: () => void toast.success('Download ready'),
    onError: (error) => {
      // Closing the save dialog is not a failure.
      if (error.name !== 'AbortError') toastAxiosError(error)
    },
  })
  // A file added between two pages can repeat a row, so keep one per key.
  const entries = [
    ...new Map(
      (listing.data?.pages ?? []).flatMap((p) => p.data).map((entry) => [entry.key, entry])
    ).values(),
  ]
  const upload = virtual?.upload
  useEffect(() => {
    if (!upload) return
    const drag = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return
      // Outside the page content the browser would open the file and leave the app.
      e.preventDefault()
      if (
        e.target instanceof Element &&
        (!e.target.closest('#app-main') || e.target.closest('[role=dialog], [role=alertdialog]'))
      ) {
        e.dataTransfer.dropEffect = 'none'
        return
      }
      const files = e.type === 'drop' ? [...e.dataTransfer.files] : []
      if (files.length) upload(pool, files, prefix)
    }
    window.addEventListener('dragover', drag)
    window.addEventListener('drop', drag)
    return () => {
      window.removeEventListener('dragover', drag)
      window.removeEventListener('drop', drag)
    }
  })
  return (
    <section aria-label="Pool files" className="space-y-3.5">
      <div className="flex flex-wrap items-center gap-2">
        <PrefixPath large prefix={prefix} open={open} />
        <Button
          variant="ghost"
          size="icon"
          className="text-muted-foreground max-md:size-11"
          title="Refresh files"
          aria-label="Refresh files"
          disabled={listing.isFetching}
          onClick={() => void listing.refetch()}
        >
          <IconRefresh className={listing.isFetching ? 'motion-safe:animate-spin' : undefined} />
        </Button>
        {virtual && (
          <>
            <NewFolderButton
              prefix={prefix}
              open={open}
              className="h-10 rounded-full border-border px-4 font-extrabold shadow-none max-md:h-11"
            />
            <Button
              className={primaryButton}
              title={`Drop files or upload · ${MAX_UPLOAD_NOTE}`}
              onClick={() => input.current?.click()}
            >
              <IconUpload /> Upload files
            </Button>
            <input
              ref={input}
              type="file"
              multiple
              hidden
              aria-label="Files to upload"
              onChange={(e) => {
                const chosen = [...(e.target.files ?? [])]
                e.target.value = ''
                if (chosen.length) virtual.upload(pool, chosen, prefix)
              }}
            />
          </>
        )}
      </div>
      {listing.isPending ? (
        <LoadingRows label="Loading files…" />
      ) : (
        <>
          {entries.length > 0 && (
            <div className="rounded-[15px] border">
              <div
                aria-hidden="true"
                className={
                  columns +
                  ' sticky top-0 z-10 hidden min-h-10 rounded-t-[14px] border-b bg-[#f6f9fd] text-[13px] font-bold text-muted-foreground @2xl:grid dark:bg-muted'
                }
              >
                <span>Name</span>
                <span>Modified</span>
                <span className="text-right">Size</span>
              </div>
              <ul className="divide-y">
                {entries.map((entry) => (
                  <Row
                    key={entry.key}
                    entry={entry}
                    open={() => (entry.type === 'folder' ? open(entry.key) : setPreviewing(entry))}
                    downloading={download.isPending && download.variables.key === entry.key}
                    download={() => download.mutate(entry)}
                    busy={download.isPending}
                    remove={virtual && (() => setDeleting(entry))}
                    deleting={removeFile.isPending && removeFile.variables.key === entry.key}
                  />
                ))}
              </ul>
              <div className="flex min-h-12 items-center justify-between border-t px-4 text-muted-foreground">
                {entries.length} {entries.length === 1 ? 'item' : 'items'} shown
                {listing.hasNextPage && !listing.isError && (
                  <Button
                    variant="ghost"
                    className="px-0 font-extrabold text-primary"
                    disabled={listing.isFetchingNextPage}
                    onClick={() => void listing.fetchNextPage()}
                  >
                    {listing.isFetchingNextPage && <Spinner />} Load more
                  </Button>
                )}
              </div>
            </div>
          )}
          {listing.isError ? (
            <Problem
              size={entries.length ? undefined : 'section'}
              error={listing.error}
              retry={() =>
                void (listing.isFetchNextPageError ? listing.fetchNextPage() : listing.refetch())
              }
            />
          ) : (
            !entries.length &&
            // Hidden rows can leave a page empty while the next one still has files.
            (listing.hasNextPage ? (
              <Button
                variant="outline"
                className="h-10 rounded-full border-border px-5 font-extrabold shadow-none max-md:h-11"
                disabled={listing.isFetchingNextPage}
                onClick={() => void listing.fetchNextPage()}
              >
                {listing.isFetchingNextPage && <Spinner />} Load more
              </Button>
            ) : (
              <SharedEmpty
                icon={virtual ? IconCloudUpload : IconFolderOpen}
                title={prefix ? 'This folder is empty' : 'This pool is empty'}
                description={
                  !virtual
                    ? 'Uploaded files will appear here.'
                    : prefix
                      ? 'The folder is saved with the first file you upload here.'
                      : `Drop files here or use Upload files, ${MAX_UPLOAD_NOTE}.`
                }
              />
            ))
          )}
        </>
      )}
      {previewing && (
        <VirtualPreview
          wsId={wsId}
          poolId={pool.id}
          entry={previewing}
          entries={entries}
          downloadingKey={download.isPending ? download.variables.key : null}
          download={(entry) => !download.isPending && download.mutate(entry)}
          close={() => setPreviewing(undefined)}
        />
      )}
      <SimpleAlertDialog
        open={!!deleting}
        onOpenChange={(isOpen) => !isOpen && setDeleting(undefined)}
        title={`Delete “${deleting?.name ?? ''}”?`}
        description="The file is deleted from the account that stores it. Cloudrive cannot restore it."
        confirmText="Delete file"
        onConfirm={() => {
          if (!deleting) return
          removeFile.mutate(
            { id: pool.id, key: deleting.key },
            { onSuccess: () => void toast.success('File deleted'), onError: toastAxiosError }
          )
        }}
      />
    </section>
  )
}

const rowAction = 'size-8 max-md:size-11 pointer-coarse:size-11'

export function Row({
  entry,
  open,
  download,
  downloading,
  busy,
  remove,
  deleting,
}: {
  entry: VirtualEntry
  open: () => void
  download: () => void
  downloading: boolean
  busy: boolean
  remove?: () => void
  deleting: boolean
}) {
  const folder = entry.type === 'folder'
  const modified = entry.modified_at ? day.format(new Date(entry.modified_at)) : '—'
  const size = entry.size === null ? '—' : formatBytes(entry.size)
  return (
    <li
      data-virtual-entry={entry.key}
      className={
        columns +
        ' min-h-[50px] py-1 transition-colors hover:bg-primary/5 focus-within:bg-primary/5'
      }
    >
      {folder ? (
        <button
          type="button"
          aria-label={`Open folder ${entry.name}`}
          onClick={open}
          className="flex min-h-9 min-w-0 cursor-pointer items-center gap-2.5 text-left font-bold hover:text-primary focus-visible:ring-2 pointer-coarse:min-h-11"
        >
          <span className="grid size-[30px] shrink-0 place-items-center rounded-lg bg-primary/10">
            <IconFolder className="size-4.5 text-primary" />
          </span>
          <span className="truncate" title={entry.name}>
            {entry.name}
          </span>
        </button>
      ) : (
        <button
          type="button"
          aria-label={`Preview ${entry.name}`}
          onClick={open}
          className="flex min-h-9 min-w-0 cursor-pointer items-center gap-2.5 text-left hover:text-primary focus-visible:ring-2 pointer-coarse:min-h-11"
        >
          <FileIcon
            fileName={entry.name}
            contentType={entry.content_type}
            className="size-[30px]"
          />
          <span className="min-w-0">
            <span className="block truncate font-bold" title={entry.name}>
              {entry.name}
            </span>
            <span className="block text-[13px] text-muted-foreground tabular-nums @2xl:hidden">
              {size} · {modified}
            </span>
          </span>
        </button>
      )}
      <span className="hidden text-muted-foreground tabular-nums @2xl:block">
        {folder ? '' : modified}
      </span>
      <span className="hidden text-right text-muted-foreground tabular-nums @2xl:block">
        {folder ? '' : size}
      </span>
      <div className="flex justify-end gap-1">
        {!folder && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={rowAction}
            title="Download"
            aria-label={`Download ${entry.name}`}
            disabled={busy}
            onClick={download}
          >
            {downloading ? <Spinner /> : <IconDownload />}
          </Button>
        )}
        {!folder && remove && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={rowAction}
            title="Delete"
            aria-label={`Delete ${entry.name}`}
            disabled={deleting}
            onClick={remove}
          >
            {deleting ? <Spinner /> : <IconTrash />}
          </Button>
        )}
      </div>
    </li>
  )
}
