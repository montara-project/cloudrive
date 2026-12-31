import { Button, LoadingRows } from '@cloudrive/shared/ui'
import { IconChevronRight, IconFolder, IconUpload } from '@tabler/icons-react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { virtualPoolQueries } from '@/lib/api/queries/virtual-pools'

import { Notice } from '../pools/pool-parts'
import { MAX_UPLOAD_NOTE } from './model'
import { NewFolderButton, PrefixPath } from './prefix-path'

/** Second half of the upload dialog: where in the virtual pool the files go. */
export function VirtualFolderStep({
  wsId,
  poolId,
  files,
  footer,
  upload,
  close,
}: {
  wsId: string
  poolId: string
  /** Files already chosen elsewhere. When empty, the button asks for them. */
  files: File[]
  /** Dialog footer that holds the upload button. */
  footer: HTMLElement | null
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
      <div className="rounded-[11px] border border-[#C6D8F0] dark:border-input">
        <div className="flex flex-wrap items-center gap-1 border-b border-[#C6D8F0] bg-[#F8FAFD] px-2 py-1 dark:border-input dark:bg-muted/50">
          <PrefixPath prefix={prefix} open={open} />
          <NewFolderButton prefix={prefix} open={open} />
        </div>
        <div className="scrollbar-seamless max-h-64 min-h-24 overflow-y-auto overscroll-contain p-1">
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
      {footer &&
        createPortal(
          <Button
            type="button"
            variant="primary"
            className="h-11 rounded-full bg-[#0078D4] px-5 font-extrabold text-white shadow-none hover:bg-[#0069BF] sm:h-[42px]"
            disabled={!listing.isSuccess}
            onClick={() => (files.length ? send(files) : input.current?.click())}
          >
            <IconUpload />
            {files.length ? 'Upload here' : 'Choose files'}
          </Button>,
          footer
        )}
    </>
  )
}
