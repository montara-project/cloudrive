import type { ReactNode } from 'react'

import { hrefToLocation } from '@cloudrive/shared/lib'
import { Button } from '@cloudrive/shared/ui'
import { IconFile, IconFolder } from '@tabler/icons-react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useQueryState } from 'nuqs'

import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'

import { useDriveActions } from './drive-actions'
import { DrivePreview } from './drive-preview'
import { GoogleReadLink, readHref } from './google-read-link'

export function GoogleBrowser({ children }: { children: ReactNode }) {
  const [trail] = useQueryState('googlePath')
  const [account] = useQueryState('account')
  const [origin] = useQueryState('fromShared')
  return trail ? (
    <ReadFolder
      key={account + ':' + trail}
      trail={trail}
      account={account ?? ''}
      shared={origin === '1'}
    />
  ) : (
    children
  )
}

function ReadFolder({
  trail,
  account,
  shared,
}: {
  trail: string
  account: string
  shared: boolean
}) {
  const { orgId, wsId } = useWorkspaceContext()
  const navigate = useNavigate()
  const { run } = useDriveActions(wsId)
  const query = useInfiniteQuery({
    ...queries.drive.metadata(wsId, account, 'browse', trail),
    gcTime: 0,
    refetchOnMount: 'always',
  })
  const pages = query.data?.pages ?? []
  const meta = pages[0]?.metadata
  const crumbs = Array.isArray(meta?.breadcrumbs) ? (meta.breadcrumbs as string[]) : []
  const ids = trail.split('.')
  const location = (depth: number) =>
    hrefToLocation(readHref(orgId, wsId, account, ids.slice(0, depth).join('.'), shared))
  const parent = location(ids.length - 1)
  const file = meta?.file ? pages[0]?.data[0] : undefined
  const entries = pages.flatMap((page) => page.data)
  const failed = query.isError || !account || !wsId
  return (
    <section className="space-y-4">
      <nav aria-label="Google Drive path" className="flex flex-wrap items-center gap-2 text-sm">
        <Link {...parent} className="underline">
          ← Back
        </Link>
        <Link {...location(0)} className="hover:underline">
          {shared ? 'Shared with me' : 'All Files'}
        </Link>
        {!failed &&
          crumbs.map((name, i) => (
            <span key={i} className="flex min-w-0 gap-2">
              /
              <Link
                {...location(i + 1)}
                className="truncate hover:underline"
                aria-current={i === crumbs.length - 1 ? 'page' : undefined}
              >
                {name}
              </Link>
            </span>
          ))}
      </nav>
      <div className="flex items-center justify-between">
        <h1 className="truncate text-lg font-semibold">
          {failed ? 'Google Drive' : (file?.name ?? crumbs.at(-1) ?? 'Google Drive')}
        </h1>
        <Button
          variant="outline"
          disabled={query.isFetching || !wsId || !account}
          onClick={() => query.refetch()}
        >
          Refresh
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">Read only</p>
      {failed ? (
        <p role="alert">
          Cannot open this item. It may have moved, access may have changed, or the shortcut is
          invalid.
        </p>
      ) : query.isLoading ? (
        <p role="status">Loading…</p>
      ) : file ? (
        <DrivePreview
          key={file.id}
          wsId={wsId}
          entry={file}
          entries={[file]}
          prefix=""
          readPath={trail}
          close={() => void navigate({ ...parent, replace: true })}
          run={run}
        />
      ) : (
        <>
          {pages.some((p) => p.metadata.partial) && (
            <p role="alert">Google returned incomplete results.</p>
          )}
          {!entries.length && !query.hasNextPage && <p>This folder is empty.</p>}
          <ul className="divide-y rounded-xl border bg-card">
            {entries.map((entry) => (
              <li key={entry.id} className="flex items-center gap-3 p-3 text-sm">
                {entry.type === 'folder' ? (
                  <IconFolder className="size-5 shrink-0" />
                ) : (
                  <IconFile className="size-5 shrink-0" />
                )}
                <GoogleReadLink entry={entry} parent={trail} shared={shared} />
              </li>
            ))}
          </ul>
          {query.hasNextPage && (
            <Button disabled={query.isFetching} onClick={() => query.fetchNextPage()}>
              Load more
            </Button>
          )}
        </>
      )}
    </section>
  )
}
