import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@cloudrive/shared/ui'
import { IconFolderOpen, IconStar } from '@tabler/icons-react'
import { useQueries } from '@tanstack/react-query'

import PageHeader from '@/components/layout/page-header'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'

import DriveFileList, { type DriveFileRow } from './drive-file-list'
import { starredFolders, starredId, useStarred } from './starred-store'

/**
 * StarredContent filters the workspace's live listing down to the objects the
 * user bookmarked. Bookmarks are local (see starred-store), so a starred object
 * that no longer appears in the listing — deleted, or the account was
 * disconnected — is simply not shown rather than rendered as a dead row.
 */
export default function StarredContent() {
  const { orgId, wsId } = useWorkspaceContext()
  const { ids } = useStarred(wsId)
  const starred = new Set(ids)
  const folders = starredFolders(ids)
  const listings = useQueries({
    queries: folders.map(({ account, prefix }) =>
      queries.s3.buckets.starredFolder(wsId, account, prefix)
    ),
  })
  const files: DriveFileRow[] = listings.flatMap((listing, index) => {
    const { prefix } = folders[index]
    return (listing.data ?? []).flatMap((entry) => {
      const id = starredId(entry.account_id, entry.name, prefix, entry.type)
      if (!starred.has(id)) return []
      return [{ ...entry, id, name: prefix + entry.name, source_name: entry.account_name }]
    })
  })

  const header = (
    <PageHeader
      title="Starred"
      description="Files and folders you starred in this workspace, kept on this device."
    />
  )

  if (!wsId) {
    return (
      <div className="flex flex-col gap-5">
        {header}
        <Empty className="rounded-2xl border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <IconStar />
            </EmptyMedia>
            <EmptyTitle>No workspace selected</EmptyTitle>
            <EmptyDescription>
              Pick a workspace in the sidebar to see its starred items.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      {header}

      <div className="rounded-2xl border bg-card">
        {listings.some((listing) => listing.isError) && (
          <p className="p-4 text-sm" role="alert">
            Some starred folders could not be read.
          </p>
        )}
        <DriveFileList
          files={files}
          isLoading={listings.some((listing) => listing.isLoading)}
          emptyMessage={
            ids.length
              ? 'No starred items available.'
              : 'Star a file or folder in My Drive to keep it here for quick access.'
          }
          hrefFor={(file) => {
            const prefix =
              file.type === 'folder'
                ? file.name + '/'
                : file.name.slice(0, file.name.lastIndexOf('/') + 1)
            const account = file.id.slice(0, file.id.indexOf('/'))
            return `/drive?${new URLSearchParams({ org: orgId, ws: wsId, prefix, account })}`
          }}
        />
      </div>

      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <IconFolderOpen className="size-3.5" />
        Stars are stored in this browser per workspace.
      </p>
    </div>
  )
}
