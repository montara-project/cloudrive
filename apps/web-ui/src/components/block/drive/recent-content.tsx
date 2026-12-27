import {
  Button,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@cloudrive/shared/ui'
import { IconClock, IconFolderOpen } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'

import PageHeader from '@/components/layout/page-header'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'

import DriveFileList, { useDriveFileHref, type DriveFileRow } from './drive-file-list'

const pageSize = 100

export default function RecentContent() {
  const { wsId } = useWorkspaceContext()
  return <RecentPage key={wsId} wsId={wsId} />
}

function RecentPage({ wsId }: { wsId: string }) {
  const [offset, setOffset] = useState(0)
  const hrefFor = useDriveFileHref()

  const filesQuery = useQuery(queries.s3.buckets.recentFiles(wsId, { offset, limit: pageSize }))

  const total = filesQuery.data?.metadata.total ?? 0
  const failed = Number(filesQuery.data?.metadata.failed_buckets) > 0
  const partial = Number(filesQuery.data?.metadata.partial_buckets) > 0
  const files = useMemo<DriveFileRow[]>(
    () =>
      (filesQuery.data?.data ?? []).map((file) => ({
        id: `${file.bucket}/${file.key}`,
        name: file.key,
        size: file.size,
        content_type: file.content_type,
        last_modified: file.last_modified,
        source_name: file.bucket,
        provider_slug: file.provider_slug,
      })),
    [filesQuery.data]
  )

  const header = (
    <PageHeader
      title="Recent"
      description="Files modified in this workspace’s mapped S3 buckets."
      leading={
        <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <IconClock className="size-5.5" />
        </div>
      }
    />
  )

  if (!wsId) {
    return (
      <div className="flex flex-col gap-5">
        {header}
        <Empty className="rounded-2xl border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <IconClock />
            </EmptyMedia>
            <EmptyTitle>No workspace selected</EmptyTitle>
            <EmptyDescription>
              Pick a workspace in the sidebar to see its recent files.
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
        {failed && (
          <p role="alert" className="p-4 text-sm">
            Some buckets could not be read. Results may be incomplete.
          </p>
        )}
        {partial && (
          <p role="alert" className="p-4 text-sm">
            Only part of some buckets was scanned. Newer files may be missing.
          </p>
        )}
        <DriveFileList
          files={files}
          isLoading={filesQuery.isLoading}
          sourceLabel="Bucket"
          emptyMessage={
            filesQuery.isError
              ? 'Could not load recent files.'
              : failed || partial || offset
                ? 'No files available on this page.'
                : 'No files found in mapped buckets.'
          }
          hrefFor={(file) => hrefFor(file.source_name)}
        />
      </div>

      {(offset > 0 || total > pageSize) && (
        <nav aria-label="Recent files" className="flex items-center justify-end gap-3 text-sm">
          <Button variant="outline" disabled={!offset} onClick={() => setOffset(offset - pageSize)}>
            Previous
          </Button>
          <span>Page {offset / pageSize + 1}</span>
          <Button
            variant="outline"
            disabled={offset + pageSize >= total}
            onClick={() => setOffset(offset + pageSize)}
          >
            Next
          </Button>
        </nav>
      )}
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <IconFolderOpen className="size-3.5" />
        Select a file to view its bucket mapping in Settings.
      </p>
    </div>
  )
}
