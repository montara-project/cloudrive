import { SimpleAlertDialog } from '@cloudrive/shared/block'
import { formatBytes, toastAxiosError } from '@cloudrive/shared/lib'
import { Button, LoadingRows, Spinner } from '@cloudrive/shared/ui'
import { IconDownload, IconFolder, IconRefresh, IconTrash, IconUpload } from '@tabler/icons-react'
import { useInfiniteQuery, useMutation } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import type { VirtualEntry, VirtualPool } from '@/lib/api/models/virtual-pools'

import { outlinePill } from '@/components/layout/page-header'
import { useVirtualPoolMutations, virtualPoolQueries } from '@/lib/api/queries/virtual-pools'
import { virtualPoolServices } from '@/lib/api/services/virtual-pools'

import FileIcon from '../dashboard/file-icon'
import { primaryButton } from '../drive/shared-controls'
import { usePoolUploads } from '../pools/pool-upload-context'
import { MAX_UPLOAD_NOTE } from './model'
import { NewFolderButton, PrefixPath } from './prefix-path'
import { Problem } from './problem'

const columns =
  'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-3 @2xl:grid-cols-[minmax(0,1fr)_8rem_6rem_4rem] @2xl:pointer-coarse:grid-cols-[minmax(0,1fr)_8rem_6rem_6rem]'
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
    <section aria-label="Pool files" className="space-y-2">
      <div className="flex flex-wrap items-center gap-1">
        <PrefixPath prefix={prefix} open={open} />
        <Button
          variant="ghost"
          size="icon"
          className="size-8 pointer-coarse:size-11"
          title="Refresh files"
          aria-label="Refresh files"
          disabled={listing.isFetching}
          onClick={() => void listing.refetch()}
        >
          <IconRefresh className={listing.isFetching ? 'motion-safe:animate-spin' : undefined} />
        </Button>
        {virtual && (
          <>
            <NewFolderButton prefix={prefix} open={open} />
            <Button
              className={primaryButton}
              title={`Drop files or upload · ${MAX_UPLOAD_NOTE}`}
              onClick={() => input.current?.click()}
            >
              <IconUpload /> Upload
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
            <div className="rounded-[14px] border border-border bg-card">
              <div
                aria-hidden="true"
                className={
                  columns +
                  ' sticky top-0 z-10 hidden rounded-t-[14px] border-b bg-muted py-2 text-xs font-medium text-muted-foreground @2xl:grid'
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
                    open={() => open(entry.key)}
                    downloading={download.isPending && download.variables.key === entry.key}
                    download={() => download.mutate(entry)}
                    busy={download.isPending}
                    remove={virtual && (() => setDeleting(entry))}
                    deleting={removeFile.isPending && removeFile.variables.key === entry.key}
                  />
                ))}
              </ul>
            </div>
          )}
          {listing.isError ? (
            <Problem
              error={listing.error}
              retry={() =>
                void (listing.isFetchNextPageError ? listing.fetchNextPage() : listing.refetch())
              }
            />
          ) : listing.hasNextPage ? (
            <Button
              variant="outline"
              className={outlinePill}
              disabled={listing.isFetchingNextPage}
              onClick={() => void listing.fetchNextPage()}
            >
              {listing.isFetchingNextPage && <Spinner />} Load more
            </Button>
          ) : (
            !entries.length && (
              <p className="rounded-[14px] border border-border p-6 text-center text-muted-foreground">
                {!virtual
                  ? 'This folder is empty.'
                  : prefix
                    ? 'This folder is empty. It is saved with the first file you upload here.'
                    : `This pool is empty. Drop files here or use Upload, ${MAX_UPLOAD_NOTE}.`}
              </p>
            )
          )}
        </>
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

const rowAction = 'size-7 pointer-coarse:size-11'

function Row({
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
        columns + ' min-h-[46px] py-1 transition-colors focus-within:bg-muted/40 hover:bg-muted/40'
      }
    >
      {folder ? (
        <button
          type="button"
          aria-label={`Open folder ${entry.name}`}
          onClick={open}
          className="flex min-h-9 min-w-0 cursor-pointer items-center gap-2.5 text-left font-medium hover:text-primary focus-visible:ring-2 pointer-coarse:min-h-11"
        >
          <span className="grid size-7 shrink-0 place-items-center">
            <IconFolder className="size-5 fill-primary/15 text-primary" />
          </span>
          <span className="truncate" title={entry.name}>
            {entry.name}
          </span>
        </button>
      ) : (
        <div className="flex min-w-0 items-center gap-2.5">
          <FileIcon fileName={entry.name} contentType={entry.content_type} className="size-7" />
          <div className="min-w-0">
            <p className="truncate font-medium" title={entry.name}>
              {entry.name}
            </p>
            <p className="text-xs text-muted-foreground tabular-nums @2xl:hidden">
              {size} · {modified}
            </p>
          </div>
        </div>
      )}
      <span className="hidden text-xs text-muted-foreground tabular-nums @2xl:block">
        {folder ? '' : modified}
      </span>
      <span className="hidden text-right text-xs text-muted-foreground tabular-nums @2xl:block">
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
