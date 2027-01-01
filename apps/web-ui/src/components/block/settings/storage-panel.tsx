import { BusyLabel, Button, Skeleton } from '@cloudrive/shared/ui'
import { useIsFetching, useQuery, useQueryClient } from '@tanstack/react-query'
import { Cloud, LayoutDashboard, Plug, RefreshCw } from 'lucide-react'
import { useQueryState } from 'nuqs'
import { useState } from 'react'
import { toast } from 'sonner'

import type { ProviderPreset } from '@/lib/api/dtos/provider-presets'

import { PageEmpty } from '@/components/block/common/page-status'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'
import { STORAGE_QUOTA_QUERY_KEY } from '@/lib/api/queries/storage_account'

import ProviderContent from '../providers/content'
import { ConnectionDialog } from '../storage/connection-dialog'
import StorageOverview from '../storage/overview'
import { StorageSetup, connectClass } from '../storage/setup'

export default function StorageSettingsPanel() {
  const { wsId, workspace, isLoading } = useWorkspaceContext()
  if (!wsId)
    return isLoading ? (
      <Skeleton className="h-48" />
    ) : (
      <PageEmpty message="Pick a workspace in the sidebar to manage its storage accounts." />
    )
  return <WorkspaceStorage key={wsId} wsId={wsId} name={workspace?.name || 'this workspace'} />
}

function WorkspaceStorage({ wsId, name }: { wsId: string; name: string }) {
  const [view, setView] = useQueryState('view')
  const providers = view === 'providers'
  const [sync, setSync] = useState(0)
  const [dialog, setDialog] = useState<{ id?: string; preset?: ProviderPreset }>()
  const connect = (id?: string, preset?: ProviderPreset) => setDialog({ id, preset })
  const client = useQueryClient()
  const summary = useQuery(queries.storageAccounts.summary(wsId))
  const catalog = useQuery(queries.providers.list({ offset: 0, limit: 100 }))
  const accountsKey = ['storage/accounts', wsId]
  const syncing =
    useIsFetching({ queryKey: accountsKey }) +
      useIsFetching({ queryKey: STORAGE_QUOTA_QUERY_KEY }) +
      useIsFetching({ queryKey: ['providers'] }) +
      useIsFetching({ queryKey: ['storage/provider-presets', wsId] }) >
    0
  async function refresh() {
    try {
      await Promise.all(
        [accountsKey, ['providers'], ['storage/provider-presets', wsId]].map((queryKey) =>
          client.invalidateQueries({ queryKey }, { throwOnError: true })
        )
      )
      setSync(Date.now())
      toast.success('Storage list refreshed')
    } catch {
      toast.error('Could not refresh all accounts and providers')
    }
  }
  const empty = summary.data?.accounts_total === 0
  const description = providers
    ? empty
      ? 'Choose which storage providers are available in '
      : 'Manage the providers and accounts connected to '
    : 'Manage storage accounts and track usage in '
  return (
    <div className="@container font-nunito text-[15px] font-semibold text-[#14243d] [--muted-foreground:#526781] [--border:#dfe8f2] [--input:#d5e3f4] dark:[--input:#304158] [--primary:#006dc5] dark:text-foreground dark:[--muted-foreground:#afc1db] dark:[--border:#304158] dark:[--primary:#9addff]">
      <div className="mx-auto max-w-[1140px] wrap-anywhere pt-2 pb-3 md:pt-[22px]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-[30px] leading-[42px] font-black tracking-tight">Storage</h1>
            <p className="mt-[5px] text-[15.5px] leading-[22px] text-muted-foreground">
              {description}
              {name}.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              variant="outline"
              className="h-[42px] rounded-full px-4 text-[15px] font-extrabold shadow-none"
              disabled={syncing}
              onClick={refresh}
            >
              {syncing ? (
                <BusyLabel>Syncing…</BusyLabel>
              ) : (
                <>
                  <RefreshCw /> Sync now
                </>
              )}
            </Button>
            {(providers || (!empty && !summary.isPending)) && (
              <Button className={connectClass} onClick={() => connect()}>
                <Plug />
                Connect account
              </Button>
            )}
          </div>
        </div>
        <nav aria-label="Storage views" className="mt-5 mb-[26px] flex gap-[30px] border-b">
          {(
            [
              ['overview', 'Overview', LayoutDashboard],
              ['providers', 'Providers', Cloud],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              aria-pressed={providers === (id === 'providers')}
              onClick={() => void setView(id)}
              className="-mb-px flex h-[46px] items-center gap-2 border-b-[3px] border-transparent px-1 font-extrabold text-muted-foreground hover:text-primary aria-pressed:border-primary aria-pressed:text-primary"
            >
              <Icon size={18} />
              {label}
            </button>
          ))}
        </nav>
        {catalog.isError && (
          <p role="alert">
            Providers unavailable.{' '}
            <button className="text-primary" onClick={() => void catalog.refetch()}>
              Retry
            </button>
          </p>
        )}
        {providers ? (
          <ProviderContent
            wsId={wsId}
            name={name}
            providers={catalog.data?.data ?? []}
            connect={connect}
          />
        ) : summary.isPending ? (
          <Skeleton className="h-52" />
        ) : empty ? (
          <StorageSetup
            providers={catalog.data?.data ?? []}
            connect={connect}
            compare={() => void setView('providers')}
          />
        ) : (
          <StorageOverview wsId={wsId} syncAt={sync} key={sync} />
        )}
        {dialog && (
          <ConnectionDialog
            wsId={wsId}
            initialProviderId={dialog.id}
            preset={dialog.preset}
            onDismiss={() => setDialog(undefined)}
          />
        )}
      </div>
    </div>
  )
}
