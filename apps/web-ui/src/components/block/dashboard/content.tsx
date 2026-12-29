import { IconPlugConnected } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { ConnectStorageAccountForm } from '@/components/block/storage/form'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'

import { DriveToolbar, useDriveActions } from '../drive/drive-actions'
import AccountHealthStrip from './account-health'
import { accountHealth, providerUsage, storageUsed } from './dashboard-model'
import RecentFiles from './recent-files'
import StorageByProvider from './storage-by-provider'
import WelcomeHeader from './welcome-header'

/**
 * The dashboard answers two questions before any file is opened: is every
 * account reachable, and where is the storage going. Recent files sits beside
 * the provider breakdown, and the header's two pills are the same write
 * actions the Drive page offers, so the queue and dialogs are shared.
 */
export default function DashboardContent() {
  const { orgId, wsId } = useWorkspaceContext()
  const [connecting, setConnecting] = useState(false)
  const summary = useQuery(queries.storageAccounts.summary(wsId))
  const accounts = useQuery(queries.storageAccounts.all(wsId))
  const providers = useQuery(queries.providers.list({ offset: 0, limit: 100 }))
  const actions = useDriveActions(wsId)

  const rows = accounts.data?.data ?? []
  const health = accountHealth(summary.data, rows)
  const groups = providerUsage(rows, providers.data?.data ?? [])

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <WelcomeHeader
        actions={
          actions.targets.length ? (
            <DriveToolbar actions={actions} variant="hero" />
          ) : (
            <button
              type="button"
              onClick={() => setConnecting(true)}
              className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-full bg-[#0078D4] px-4.5 text-[15px] font-bold text-white transition-colors hover:bg-[#0069BF] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 dark:bg-[#4C9EFF] dark:text-[#081929]"
            >
              <IconPlugConnected className="size-4.5" aria-hidden="true" />
              Connect storage
            </button>
          )
        }
      />
      <AccountHealthStrip health={health} orgId={orgId} wsId={wsId} />
      <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_21rem] xl:grid-cols-[minmax(0,1fr)_27.5rem]">
        <RecentFiles />
        <StorageByProvider
          groups={groups}
          used={storageUsed(summary.data, rows)}
          accountTotal={health.total}
          onConnect={() => setConnecting(true)}
        />
      </div>
      {wsId && (
        <ConnectStorageAccountForm wsId={wsId} open={connecting} onOpenChange={setConnecting} />
      )}
    </div>
  )
}
