import { Button, LoadingRows } from '@cloudrive/shared/ui'
import { IconChevronRight, IconFolder, IconUpload } from '@tabler/icons-react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import { virtualPoolQueries } from '@/lib/api/queries/virtual-pools'

import { Notice } from '../pools/pool-parts'
import { MAX_UPLOAD_NOTE } from './model'
import { NewFolderButton, PrefixPath } from './prefix-path'

/** Second half of the upload dialog: where in the virtual pool the files go. */
export function VirtualFolderStep({
  wsId,
  poolId,
  files,
  upload,
  close,
}: {
  wsId: string
  poolId: string
  /** Files already chosen elsewhere. When empty, the button asks for them. */
  files: File[]
  upload: (files: File[], prefix: string) => void
  close: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [prefix, open] = useState('')
  const listing = useInfiniteQuery(virtualPoolQueries.files(wsId, poolId, prefix))
  const folders = (listing.data?.pages ?? [])
    .flatMap((page) => page.data)
    .filter((entry) => entry.type === 'folder')
  const send = (chosen: File[]) => {
    if (!chosen.length) return
    upload(chosen, prefix)
    close()
  }
  return (
    <>
      <div className="rounded-lg border">
        <div className="flex flex-wrap items-center gap-1 border-b bg-muted/50 px-2 py-1">
          <PrefixPath prefix={prefix} open={open} />
          <NewFolderButton prefix={prefix} open={open} />
        </div>
        <div className="max-h-64 min-h-24 overflow-y-auto overscroll-contain p-1">
          {listing.isPending ? (
            <LoadingRows label="Loading folders…" count={3} className="px-2" />
          ) : listing.isError ? (
            <Notice error={listing.error} retry={() => void listing.refetch()} />
          ) : (
            <>
              {folders.map((folder) => (
                <Button
                  key={folder.key}
                  type="button"
                  variant="ghost"
                  className="h-auto min-h-9 w-full justify-start text-left whitespace-normal pointer-coarse:min-h-11"
                  onClick={() => open(folder.key)}
                >
                  <IconFolder className="shrink-0 text-primary" />
                  <span className="min-w-0 wrap-anywhere">{folder.name}</span>
                  <IconChevronRight className="ms-auto shrink-0 text-muted-foreground" />
                </Button>
              ))}
              {!folders.length && !listing.hasNextPage && (
                <p className="p-3 text-center text-muted-foreground">
                  No subfolders. Files go into this folder.
                </p>
              )}
              {listing.hasNextPage && (
                <Button
                  type="button"
                  variant="ghost"
                  className="w-full"
                  disabled={listing.isFetchingNextPage}
                  onClick={() => void listing.fetchNextPage()}
                >
                  Load more
                </Button>
              )}
            </>
          )}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        The pool picks the account for each file. {MAX_UPLOAD_NOTE}.
      </p>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        aria-label="Files for virtual pool"
        onChange={(e) => send([...(e.target.files ?? [])])}
      />
      <div className="flex flex-wrap justify-end gap-2 pt-1">
        <Button type="button" variant="outline" onClick={close}>
          Cancel
        </Button>
        <Button
          type="button"
          variant="primary"
          disabled={!listing.isSuccess}
          onClick={() => (files.length ? send(files) : input.current?.click())}
        >
          <IconUpload />
          {files.length ? 'Upload here' : 'Choose files'}
        </Button>
      </div>
    </>
  )
}
