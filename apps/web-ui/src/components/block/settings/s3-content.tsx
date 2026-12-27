import { LoadingRows } from '@cloudrive/shared/ui'
import { useQuery } from '@tanstack/react-query'
import { useQueryState } from 'nuqs'

import PageHeader from '@/components/layout/page-header'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'

import S3Anatomy from './s3-anatomy'
import S3KeysCard from './s3-keys'

export default function S3GatewayContent() {
  const { workspace, wsId } = useWorkspaceContext()
  const [, setView] = useQueryState('view')
  const config = useQuery(queries.s3.buckets.config())
  const { endpoint, region } = config.data ?? {}
  const buckets = useQuery({
    ...queries.s3.buckets.list(wsId, { limit: 1 }),
    enabled: !!(wsId && endpoint && region),
  })

  if (!wsId) {
    return (
      <div className="flex min-w-0 w-full max-w-[1240px] wrap-anywhere flex-col gap-5 pb-8">
        <p className="py-10 text-center text-sm text-muted-foreground">
          Pick a workspace in the sidebar to manage the S3 gateway.
        </p>
      </div>
    )
  }

  return (
    <div className="flex min-w-0 w-full max-w-[1240px] wrap-anywhere flex-col gap-5 pb-8">
      <PageHeader
        title="S3 Gateway"
        breadcrumb={<>Settings / Storage &amp; Workspace / S3 Gateway</>}
        description={
          <>
            Endpoint and access keys for apps talking to {workspace?.name ?? 'this workspace'} over
            S3.
          </>
        }
      />

      {config.isLoading ? (
        <LoadingRows label="Loading settings…" count={3} />
      ) : config.isError || !endpoint || !region ? (
        <p className="rounded-xl border p-5 text-sm" role="status">
          {config.isError ? 'Could not load S3 settings.' : 'Endpoint S3 belum tersedia.'}
        </p>
      ) : (
        <S3Anatomy endpoint={endpoint} region={region} bucket={buckets.data?.data[0]?.name} />
      )}

      <S3KeysCard wsId={wsId} />

      <footer className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 text-sm leading-relaxed text-muted-foreground">
          Region and path-style are set by the server. Keys revoke right away; bucket mappings live
          in the Buckets view.
        </p>
        <button
          type="button"
          onClick={() => void setView('buckets')}
          className="max-w-full cursor-pointer text-sm font-bold text-primary hover:underline"
        >
          Open bucket mappings →
        </button>
      </footer>
    </div>
  )
}
