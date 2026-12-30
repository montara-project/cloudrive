import { cn } from '@cloudrive/shared/lib'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'

import { DriveToolbar, useDriveActions } from '../drive/drive-actions'
import { ConnectAccountButton } from '../storage/connect-account-button'
import { ConnectionDialog } from '../storage/connection-dialog'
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
    <div className="flex min-w-0 flex-col gap-4 font-nunito leading-[1.4] [--muted-foreground:#52657D] dark:[--muted-foreground:#afc1db]">
      <WelcomeHeader
        actions={
          actions.targets.length ? (
            <DriveToolbar actions={actions} variant="hero" />
          ) : (
            <ConnectAccountButton onClick={() => setConnecting(true)} />
          )
        }
      />
      <AccountHealthStrip health={health} orgId={orgId} wsId={wsId} />
      <div
        className={cn(
          'grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_21rem] xl:grid-cols-[minmax(0,1fr)_27.5rem]',
          '[&_h2]:text-[18px] [&_h2]:tracking-[-0.3px]',
          health.total > 0
            ? 'sm:[&_h2]:text-[21px] sm:[&_h2]:tracking-[-0.4px] [&_header_a]:font-extrabold'
            : '[&_header_a]:font-bold'
        )}
      >
        <RecentFiles />
        <StorageByProvider
          groups={groups}
          used={storageUsed(summary.data, rows)}
          accountTotal={health.total}
          onConnect={() => setConnecting(true)}
        />
      </div>
      {wsId && connecting && (
        <ConnectionDialog key={wsId} wsId={wsId} onDismiss={() => setConnecting(false)} />
      )}
    </div>
  )
}
