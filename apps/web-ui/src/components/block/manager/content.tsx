import { LoadingRows, Tabs, TabsContent, TabsList, TabsTrigger } from '@cloudrive/shared/ui'
import { useQuery } from '@tanstack/react-query'
import { parseAsStringLiteral, useQueryState } from 'nuqs'
import { useState } from 'react'

import type { TransferPrefill } from '@/lib/api/dtos/transfer-center'

import PageHeader from '@/components/layout/page-header'
import { usePoolAccess } from '@/hooks/use-pool-access'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'

import Cleanup from './cleanup'
import Overview from './overview'
import Rebalance from './rebalance'
import Settings from './settings'
import Transfers from './transfers/content'

const tabs = {
  overview: 'Overview',
  cleanup: 'Clean up',
  rebalance: 'Rebalance',
  transfers: 'Transfers',
  settings: 'Settings',
} as const
type Tab = keyof typeof tabs
const names = Object.keys(tabs) as Tab[]

export default function StorageManager() {
  const { wsId, isLoading } = useWorkspaceContext()
  const { orgId, userId, allowed } = usePoolAccess()
  // Same query as usePoolAccess, read here only to tell "checking" from "not allowed".
  const members = useQuery({
    ...queries.organizations.members.list(orgId, { limit: 100 }),
    enabled: !!orgId && !!userId,
  })
  return (
    <div className="@container flex min-w-0 flex-col gap-5 text-sm">
      {isLoading || (wsId && members.isPending) ? (
        <LoadingRows label="Loading Storage Manager…" count={3} />
      ) : !wsId ? (
        <p>Select a workspace to manage its storage.</p>
      ) : !allowed ? (
        <p role="alert">Only organization owners and admins can use Storage Manager.</p>
      ) : (
        <Manager
          key={wsId}
          wsId={wsId}
          owner={members.data?.data.find((m) => m.user_id === userId)?.role === 'owner'}
        />
      )}
    </div>
  )
}

function Manager({ wsId, owner }: { wsId: string; owner: boolean }) {
  const [tab, setTab] = useQueryState(
    'tab',
    parseAsStringLiteral(names).withDefault('overview').withOptions({ history: 'push' })
  )
  const [prefill, setPrefill] = useState<TransferPrefill>()
  return (
    <>
      {' '}
      {tab !== 'transfers' && (
        <PageHeader
          title="Storage Manager"
          description="See how full each account is, free up space and move files between accounts."
        />
      )}{' '}
      <Tabs value={tab} onValueChange={(value) => void setTab(value as Tab)} className="min-w-0">
        <TabsList variant="line" size="sm" className="flex-wrap gap-y-0">
          {names.map((name) => (
            <TabsTrigger key={name} value={name} className="min-h-11 text-sm">
              {tabs[name]}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="overview" className="mt-5">
          <Overview wsId={wsId} />
        </TabsContent>
        <TabsContent value="cleanup" className="mt-5">
          <Cleanup
            wsId={wsId}
            owner={owner}
            transfer={(next) => {
              setPrefill(next)
              void setTab('transfers')
            }}
          />
        </TabsContent>
        <TabsContent value="rebalance" className="mt-5">
          <Rebalance wsId={wsId} owner={owner} showTransfers={() => void setTab('transfers')} />
        </TabsContent>
        <TabsContent value="transfers" className="mt-3">
          <Transfers prefill={prefill} onPrefillUsed={() => setPrefill(undefined)} />
        </TabsContent>
        <TabsContent value="settings" className="mt-5">
          <Settings wsId={wsId} />
        </TabsContent>
      </Tabs>
    </>
  )
}
