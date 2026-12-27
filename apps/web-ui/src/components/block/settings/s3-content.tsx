import { useQuery } from '@tanstack/react-query'
import { useQueryState } from 'nuqs'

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
      <div className="flex w-full max-w-[1240px] flex-col gap-5 pt-6 pb-8">
        <p className="py-10 text-center text-sm text-muted-foreground">
          Pick a workspace in the sidebar to manage the S3 gateway.
        </p>
      </div>
    )
  }

  return (
    <div className="flex w-full max-w-[1240px] flex-col gap-5 pt-6 pb-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1.5">
          <p className="text-xs text-muted-foreground">
            Settings&nbsp;&nbsp;/&nbsp;&nbsp;Storage &amp; Workspace&nbsp;&nbsp;/&nbsp;&nbsp;S3
            Gateway
          </p>
          <h2 className="font-nunito text-[26px] leading-[1.15] font-extrabold tracking-tight text-foreground">
            S3 Gateway
          </h2>
          <p className="text-[13.5px] leading-relaxed text-muted-foreground">
            Endpoint and access keys for apps talking to {workspace?.name ?? 'this workspace'} over
            S3.
          </p>
        </div>
      </header>

      {config.isLoading ? (
        <p>Loading S3 settings…</p>
      ) : config.isError || !endpoint || !region ? (
        <p className="rounded-xl border p-5 text-sm" role="status">
          {config.isError ? 'Could not load S3 settings.' : 'Endpoint S3 belum tersedia.'}
        </p>
      ) : (
        <S3Anatomy endpoint={endpoint} region={region} bucket={buckets.data?.data[0]?.name} />
      )}

      <S3KeysCard wsId={wsId} />

      <footer className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 text-[12.5px] leading-relaxed text-muted-foreground">
          Region and path-style are set by the server. Keys revoke right away; bucket mappings live
          in the Buckets view.
        </p>
        <button
          type="button"
          onClick={() => void setView('buckets')}
          className="shrink-0 cursor-pointer text-[12.5px] font-bold text-primary hover:underline"
        >
          Open bucket mappings →
        </button>
      </footer>
    </div>
  )
}
