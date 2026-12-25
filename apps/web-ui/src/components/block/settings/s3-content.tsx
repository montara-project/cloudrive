import { IconShieldCheck } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useQueryState } from 'nuqs'

import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'

import S3Anatomy from './s3-anatomy'
import S3KeysCard from './s3-keys'

/**
 * Settings — S3 Gateway (Redesign): endpoint + signing keys for apps talking
 * to this workspace over S3, shown on one real request. Buckets stay in the
 * `?view=buckets` panel (existing mapping UI); the anatomy links there.
 * Region/path-style are server config (env), displayed as the gateway's
 * actual posture — the gateway listener is path-style only today.
 */
export default function S3GatewayContent() {
  const { workspace, wsId } = useWorkspaceContext()
  const [, setView] = useQueryState('view')
  const buckets = useQuery(queries.s3.buckets.list(wsId ?? '', { limit: 100 }))
  const accounts = useQuery(queries.storageAccounts.list(wsId ?? '', { offset: 0, limit: 100 }))
  const providers = useQuery(queries.providers.list())

  if (!wsId) {
    return (
      <div className="flex w-full max-w-[1240px] flex-col gap-5 pt-6 pb-8">
        <p className="py-10 text-center text-sm text-muted-foreground">
          Pick a workspace in the sidebar to manage the S3 gateway.
        </p>
      </div>
    )
  }

  const bucketRows = buckets.data?.data ?? []
  const firstBucket = bucketRows[0]
  const providerById = new Map((providers.data?.data ?? []).map((p) => [p.id, p]))
  const accountById = new Map((accounts.data?.data ?? []).map((a) => [a.id, a]))
  const firstProvider = firstBucket
    ? providerById.get(accountById.get(firstBucket.storage_account_id)?.provider_id ?? '')?.name
    : undefined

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
            S3, shown on one real request.
          </p>
        </div>
        <span className="inline-flex shrink-0 items-center gap-2 rounded-full border border-border bg-card px-3.5 py-2 text-[12.5px] font-semibold shadow-xs">
          <span className="size-2 rounded-full bg-[#0f8a55]" aria-hidden="true" />
          Gateway up
          <span className="font-normal text-muted-foreground">· path-style listener</span>
          <IconShieldCheck className="size-3.5 text-[#0f8a55]" aria-hidden="true" />
        </span>
      </header>

      <S3Anatomy
        bucket={firstBucket}
        bucketCount={bucketRows.length}
        providerName={firstProvider}
      />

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
