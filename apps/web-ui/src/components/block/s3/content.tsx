import { LoadingRows } from '@cloudrive/shared/ui'
import { useQuery } from '@tanstack/react-query'
import { useQueryState } from 'nuqs'

import { useAccountLinks } from '@/components/layout/use-account-links'
import { useGatewayAccess } from '@/hooks/use-gateway-access'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'

import BucketsTab from './buckets-tab'
import GatewayHeader from './gateway-header'

export default function S3Content() {
  const { workspace, wsId, orgId, isLoading } = useWorkspaceContext()
  const canManage = useGatewayAccess(orgId)
  const [, setView] = useQueryState('view')
  const credentials = () => void setView(null)
  const accounts = useAccountLinks(wsId)
  const buckets = useQuery(queries.s3.buckets.list(wsId, { limit: 100 }))
  if (isLoading) return <LoadingRows label="Loading workspace…" count={3} />
  if (!wsId) return <p>Pick a workspace in the sidebar to manage the S3 gateway.</p>
  const name = workspace?.name || 'this workspace'
  const rows = buckets.data?.data ?? []
  return (
    <div className="@container font-nunito text-[15px] font-semibold text-[#14243d] [--muted-foreground:#465f7c] [--border:#dfe8f2] [--primary:#006dc5] dark:text-foreground dark:[--muted-foreground:#afc1db] dark:[--border:#304158] dark:[--primary:#9addff]">
      <div className="mx-auto max-w-[1140px] pt-2 pb-3 wrap-anywhere md:pt-[22px]">
        <GatewayHeader workspace={name} />
        {buckets.isError ? (
          <p role="alert">
            Could not load bucket mappings.{' '}
            <button
              type="button"
              className="text-primary underline"
              onClick={() => void buckets.refetch()}
            >
              Try again
            </button>
          </p>
        ) : buckets.isPending || accounts.loading ? (
          <LoadingRows label="Loading bucket mappings…" count={3} />
        ) : (
          <BucketsTab
            key={wsId}
            wsId={wsId}
            workspace={name}
            rows={rows}
            total={buckets.data.metadata?.total ?? rows.length}
            accounts={accounts}
            canManage={canManage}
            credentials={credentials}
          />
        )}
      </div>
    </div>
  )
}
