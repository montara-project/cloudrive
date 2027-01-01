import { formatBytes } from '@cloudrive/shared/lib'
import { Button, LoadingRows } from '@cloudrive/shared/ui'
import { IconFolder } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { PageEmpty } from '@/components/block/common/page-status'
import { cleanupQueries } from '@/lib/api/queries/manager-cleanup'

import { count, Failure } from './parts'

export default function CleanupFolders({ wsId, account }: { wsId: string; account: string }) {
  const [path, setPath] = useState<{ id: string; name: string }[]>([])
  const query = useQuery(cleanupQueries.folders(wsId, account, path.at(-1)?.id ?? ''))
  if (!account)
    return <PageEmpty message="Select one account to see its folder sizes." size="section" />
  const largest = Math.max(1, ...(query.data?.data.map((folder) => folder.size ?? 0) ?? []))
  return (
    <div className="space-y-3">
      <nav aria-label="Folder path" className="flex flex-wrap items-center gap-1">
        {[{ id: '', name: 'All folders' }, ...path].map((folder, i) => (
          <Button
            key={folder.id}
            type="button"
            variant="ghost"
            className="h-auto min-h-9 max-w-full whitespace-normal wrap-anywhere"
            aria-current={i === path.length ? 'page' : undefined}
            disabled={i === path.length}
            onClick={() => setPath(path.slice(0, i))}
          >
            {i > 0 && '/ '}
            {folder.name}
          </Button>
        ))}
      </nav>
      {query.isPending ? (
        <LoadingRows label="Loading folder sizes…" count={5} />
      ) : query.isError ? (
        <Failure error={query.error} retry={() => void query.refetch()} size="section" />
      ) : (
        <>
          {query.data.metadata.partial && (
            <p role="alert">These sizes are incomplete. Scan again to see everything.</p>
          )}
          {!!query.data.metadata.direct?.files && (
            <p className="text-muted-foreground">
              {count(query.data.metadata.direct.files, 'file')} directly in this folder,{' '}
              {formatBytes(query.data.metadata.direct.size)}
            </p>
          )}
          {!query.data.data.length ? (
            <PageEmpty message="No folders here." size="section" />
          ) : (
            <ul className="divide-y rounded-xl border bg-card">
              {query.data.data.map((folder) => (
                <li key={folder.file_id || folder.key}>
                  <button
                    type="button"
                    className="flex w-full cursor-pointer items-center gap-3 p-3 text-left hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() =>
                      setPath([
                        ...path,
                        { id: folder.file_id || folder.key || '', name: folder.name },
                      ])
                    }
                  >
                    <IconFolder aria-hidden className="size-5 shrink-0" />
                    <span className="min-w-0 flex-1 space-y-1">
                      <span className="block font-medium wrap-anywhere">{folder.name}</span>
                      <span
                        aria-hidden
                        className="block h-1.5 overflow-hidden rounded-full bg-secondary"
                      >
                        <span
                          className="block h-full rounded-full bg-primary"
                          style={{ width: `${((folder.size ?? 0) / largest) * 100}%` }}
                        />
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {count(folder.files, 'file')}, {count(folder.folders, 'folder')}
                      </span>
                    </span>
                    <span className="shrink-0 tabular-nums">{formatBytes(folder.size)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  )
}
