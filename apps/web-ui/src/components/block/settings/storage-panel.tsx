import { BusyLabel, Button } from '@cloudrive/shared/ui'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@cloudrive/shared/ui'
import { IconChartPie, IconCloud, IconPlugConnected, IconRefresh } from '@tabler/icons-react'
import { useIsFetching, useQueryClient } from '@tanstack/react-query'
import { useQueryState } from 'nuqs'
import { useState } from 'react'
import { toast } from 'sonner'

import { ConnectStorageAccountForm } from '@/components/block/storage/form'
import StorageOverview from '@/components/block/storage/overview'
import PageHeader from '@/components/layout/page-header'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { STORAGE_QUOTA_QUERY_KEY } from '@/lib/api/queries/storage_account'

import ProviderContent from '../providers/content'

export default function StorageSettingsPanel() {
  const { wsId, workspace } = useWorkspaceContext()
  const [view, setView] = useQueryState('view')
  const [sync, setSync] = useState(0)
  const [openAdd, setOpenAdd] = useState(false)
  const queryClient = useQueryClient()

  const accountsKey = ['storage/accounts', wsId]
  const fetchingAccounts = useIsFetching({ queryKey: accountsKey })
  const fetchingQuota = useIsFetching({ queryKey: STORAGE_QUOTA_QUERY_KEY })
  const isSyncing = fetchingAccounts + fetchingQuota > 0

  const handleSync = async () => {
    try {
      await queryClient.invalidateQueries({ queryKey: accountsKey }, { throwOnError: true })
      setSync(Date.now())
      toast.success('Storage list refreshed')
    } catch {
      toast.error('Could not refresh all accounts and quotas')
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={view === 'providers' ? 'Providers' : 'Storage'}
        description={
          view === 'providers'
            ? 'Storage providers available for connecting accounts.'
            : workspace
              ? `View all cloud accounts connected to ${workspace.name}, then connect or disconnect accounts.`
              : 'View all cloud accounts, their quotas, then connect or disconnect accounts.'
        }
        actions={
          <>
            <Button
              variant="outline"
              size="md"
              className="rounded-full"
              disabled={!wsId || isSyncing}
              onClick={handleSync}
            >
              {isSyncing ? (
                <BusyLabel>Syncing…</BusyLabel>
              ) : (
                <>
                  <IconRefresh className="size-4" /> Sync now
                </>
              )}
            </Button>
            <Button
              variant="primary"
              size="md"
              className="rounded-full"
              disabled={!wsId}
              onClick={() => setOpenAdd(true)}
            >
              <IconPlugConnected className="size-4" /> Connect
            </Button>
          </>
        }
      />
      <Tabs
        value={view === 'providers' ? 'providers' : 'overview'}
        onValueChange={(value) => setView(value)}
        className="flex flex-col gap-4"
      >
        <TabsList className="h-auto w-fit max-w-full flex-wrap rounded-2xl border bg-background p-1">
          <TabsTrigger
            value="overview"
            className="rounded-full px-3 data-[state=active]:bg-primary/10 data-[state=active]:text-primary"
          >
            <IconChartPie className="size-4" /> Overview
          </TabsTrigger>
          <TabsTrigger
            value="providers"
            className="rounded-full px-3 data-[state=active]:bg-primary/10 data-[state=active]:text-primary"
          >
            <IconCloud className="size-4" /> Providers
          </TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="mt-0">
          <StorageOverview syncAt={sync} key={sync} onConnect={() => setOpenAdd(true)} />
        </TabsContent>
        <TabsContent value="providers" className="mt-0">
          <ProviderContent />
        </TabsContent>
      </Tabs>

      {wsId && <ConnectStorageAccountForm wsId={wsId} open={openAdd} onOpenChange={setOpenAdd} />}
    </div>
  )
}
