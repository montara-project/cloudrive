import { LoadingRows } from '@cloudrive/shared/ui'
import { IconAlertTriangle, IconLock } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'

import { PageEmpty } from '@/components/block/common/page-status'
import { useGatewayAccess } from '@/hooks/use-gateway-access'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'

import GatewayHeader from '../s3/gateway-header'
import S3Anatomy from './s3-anatomy'
import S3KeysCard from './s3-keys'
import S3WebDav from './s3-webdav'

export default function S3GatewayContent() {
  const { workspace, wsId, orgId, isLoading } = useWorkspaceContext()
  const canManage = useGatewayAccess(orgId)
  const config = useQuery(queries.s3.buckets.config())
  const { endpoint, region } = config.data ?? {}
  const buckets = useQuery({
    ...queries.s3.buckets.list(wsId, { limit: 1 }),
    enabled: !!(wsId && endpoint && region),
  })

  if (isLoading) return <LoadingRows label="Loading workspace…" count={3} />
  if (!wsId)
    return <PageEmpty message="Pick a workspace in the sidebar to manage the S3 gateway." />

  const name = workspace?.name || 'this workspace'
  return (
    <div className="@container font-nunito text-[15px] font-semibold text-[#14243d] [--muted-foreground:#465f7c] [--border:#dfe8f2] dark:text-foreground dark:[--muted-foreground:#afc1db] dark:[--border:#304158]">
      <div className="mx-auto max-w-[1140px] space-y-8 pt-2 pb-3 wrap-anywhere md:pt-[22px]">
        <GatewayHeader workspace={name} />
        <section>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-extrabold">Connection details</h2>
            <span className="flex items-center gap-2 text-sm text-muted-foreground">
              <IconLock size={16} />
              Managed by the server
            </span>
          </div>
          {config.isLoading ? (
            <LoadingRows label="Loading settings…" count={3} />
          ) : config.isError || !endpoint || !region ? (
            <div
              className="flex gap-4 rounded-[14px] bg-[#fff7e8] p-6 text-[#854300] dark:bg-amber-950/40 dark:text-amber-200"
              role="status"
            >
              <IconAlertTriangle className="mt-0.5 shrink-0" />
              <div>
                <h3 className="text-lg font-extrabold">S3 endpoint unavailable</h3>
                {config.isError ? (
                  <p>
                    Could not load S3 settings.{' '}
                    <button
                      type="button"
                      className="font-extrabold underline"
                      onClick={() => void config.refetch()}
                    >
                      Try again
                    </button>
                  </p>
                ) : (
                  <p className="mt-1 max-w-[890px]">
                    Ask your server administrator to configure the S3 endpoint and signing region.{' '}
                    {canManage
                      ? 'You can create a key now, but clients can’t connect until the endpoint is available.'
                      : 'Clients can’t connect until the endpoint is available.'}{' '}
                    {canManage && (
                      <>
                        Set <code>S3_PUBLIC_ENDPOINT</code> and <code>S3_REGION</code> for the API,
                        then restart it.
                      </>
                    )}
                  </p>
                )}
              </div>
            </div>
          ) : (
            <S3Anatomy endpoint={endpoint} region={region} bucket={buckets.data?.data[0]?.name} />
          )}
        </section>
        {endpoint && <S3WebDav endpoint={endpoint} />}
        <S3KeysCard key={wsId} wsId={wsId} workspace={name} canManage={canManage} />
      </div>
    </div>
  )
}
