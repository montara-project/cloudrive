import {
  LoadingRows,
  BusyLabel,
  Button,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@cloudrive/shared/ui'
import { IconFolderOpen, IconStar } from '@tabler/icons-react'
import { useInfiniteQuery, useQueries } from '@tanstack/react-query'

import { AccountIdentity } from '@/components/layout/account-identity'
import PageHeader from '@/components/layout/page-header'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'

import DriveFileList, { type DriveFileRow } from './drive-file-list'
import { GoogleAccountPage } from './google-account-page'
import { useGoogleAccounts } from './google-accounts'
import { starredFolders, starredId, useStarred } from './starred-store'

function GoogleStars({ account, label }: { account: string; label: string }) {
  const { orgId, wsId } = useWorkspaceContext()
  const stars = useInfiniteQuery(queries.drive.metadata(wsId, account, 'starred'))
  const files =
    stars.data?.pages.flatMap((page) =>
      page.data.map((entry) => ({
        ...entry,
        entry,
        name: (entry.prefix ?? '') + entry.name,
        source_name: entry.account_name,
      }))
    ) ?? []
  return (
    <section className="space-y-2">
      <h2 className="font-medium wrap-anywhere">
        <AccountIdentity wrap name={label!} slug="google_drive" />
      </h2>
      {stars.isError && <p role="alert">Could not load Google stars.</p>}
      {stars.data?.pages.some((p) => p.metadata.partial) && (
        <p role="alert">Some stars could not be verified.</p>
      )}
      <div className="rounded-2xl border bg-card">
        <DriveFileList
          files={files}
          isLoading={stars.isLoading}
          emptyMessage="No Google stars available."
          hrefFor={(file) => {
            const prefix =
              file.type === 'folder'
                ? file.name + '/'
                : file.name.slice(0, file.name.lastIndexOf('/') + 1)
            return `/drive?${new URLSearchParams({ org: orgId, ws: wsId, account, prefix })}`
          }}
        />
      </div>
      {stars.hasNextPage && (
        <Button
          variant="outline"
          className="h-auto min-h-9 max-w-full whitespace-normal wrap-anywhere"
          disabled={stars.isFetchingNextPage}
          onClick={() => stars.fetchNextPage()}
        >
          {stars.isFetchingNextPage ? <BusyLabel>Loading…</BusyLabel> : 'Load more stars'}
        </Button>
      )}
    </section>
  )
}

export default function StarredContent() {
  const { orgId, wsId } = useWorkspaceContext()
  const google = useGoogleAccounts(wsId)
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
      return [
        {
          ...entry,
          entry: { ...entry, prefix },
          id,
          name: prefix + entry.name,
          source_name: entry.account_name,
        },
      ]
    })
  })

  const header = (
    <PageHeader
      title="Starred"
      description="Google stars are shared by everyone using the connected account. Other bookmarks stay on this device."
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

      {google.failed && <p role="alert">Could not load Google accounts.</p>}
      {google.loading && <LoadingRows label="Loading accounts…" count={3} />}
      <GoogleAccountPage key={wsId} google={google}>
        {(a) => <GoogleStars key={a.id} account={a.id} label={google.names.get(a.id)!} />}
      </GoogleAccountPage>
      <h2 className="font-medium">On this device</h2>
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
        Older Google bookmarks stay here until you remove them in My Drive.
      </p>
    </div>
  )
}
