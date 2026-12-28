import { formatBytes } from '@cloudrive/shared/lib'
import { BusyLabel, Button } from '@cloudrive/shared/ui'
import { IconChevronRight, IconFolder, IconRefresh, IconUpload } from '@tabler/icons-react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useRef } from 'react'

import type { Pool, PoolFile } from '@/lib/api/models/pools'

import { poolQueries } from '@/lib/api/queries/pools'

import type { PoolTarget } from './pool-queue'

import FileIcon from '../dashboard/file-icon'
import { accountLabel } from './pool-model'
import { isDenied, Notice } from './pool-parts'

type Props = {
  wsId: string
  pool: Pool
  folder: string | null
  open: (folder: string | null) => void
  upload: (files: File[], target: PoolTarget) => void
}

export function PoolFiles({ wsId, pool, folder, open, upload }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const query = useInfiniteQuery(poolQueries.files(wsId, pool.id, folder ?? undefined))
  const denied = isDenied(query.error)
  const pages = denied || query.isRefetchError ? [] : (query.data?.pages ?? [])
  const latest = pages.at(-1)?.metadata
  // A rescan between pages can shift rows, so keep one row per file ID.
  const files = [...new Map(pages.flatMap((p) => p.data).map((file) => [file.id, file])).values()]
  const names = new Map(pool.members.map((m) => [m.account_id, accountLabel(m)]))
  const crumbs = latest?.breadcrumbs ?? []
  const hidden = latest?.accounts.filter((a) => a.status !== 'ok' && a.status !== 'read_only') ?? []
  const uploadable = !!latest && pool.members.some((m) => m.can_upload)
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
                  className="h-auto min-h-9 min-w-0 whitespace-normal text-left wrap-anywhere"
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
            <FileRow key={file.id} file={file} names={names} open={() => open(file.id)} />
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
    </section>
  )
}

type RowProps = { file: PoolFile; names: Map<string, string>; open: () => void }

function FileRow({ file, names, open }: RowProps) {
  const owner = file.owner
    ? (file.owner.account_id && names.get(file.owner.account_id)) ||
      file.owner.email ||
      file.owner.name
    : 'Unknown'
  const access = file.account_ids.map((id) => names.get(id)).filter(Boolean)
  return (
    <li
      data-pool-file={file.id}
      className="grid min-w-0 gap-x-4 gap-y-1 p-3 @2xl:grid-cols-[2fr_1.5fr_auto] @2xl:items-center"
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
        <a
          href={'https://drive.google.com/open?' + new URLSearchParams({ id: file.id })}
          target="_blank"
          rel="noopener noreferrer"
          title="Open in Google Drive"
          className="flex min-h-11 min-w-0 items-center gap-3 font-medium hover:text-primary hover:underline focus-visible:ring-2"
        >
          <FileIcon fileName={file.name} contentType={file.mime_type} />
          <span className="min-w-0 wrap-anywhere">{file.name}</span>
        </a>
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
    </li>
  )
}
