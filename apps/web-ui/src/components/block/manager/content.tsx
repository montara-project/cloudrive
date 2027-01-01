import { LoadingRows, Tabs, TabsContent, TabsList, TabsTrigger } from '@cloudrive/shared/ui'
import {
  IconLayoutDashboard,
  IconBrush,
  IconScale,
  IconArrowsExchange,
  IconAdjustmentsHorizontal,
} from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { parseAsStringLiteral, useQueryState } from 'nuqs'
import { useState } from 'react'

import type { TransferPrefill } from '@/lib/api/dtos/transfer-center'

import { PageEmpty, PageError } from '@/components/block/common/page-status'
import { usePoolAccess } from '@/hooks/use-pool-access'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'
import { capacityQueries } from '@/lib/api/queries/manager-capacity'

import type { TransferStart } from './overview-model'

import Cleanup from './cleanup'
import Overview, { CheckNow } from './overview'
import { Failure } from './parts'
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
const icons = {
  overview: IconLayoutDashboard,
  cleanup: IconBrush,
  rebalance: IconScale,
  transfers: IconArrowsExchange,
  settings: IconAdjustmentsHorizontal,
}
const names = Object.keys(tabs) as Tab[]

function revealTab(button: HTMLButtonElement | null) {
  button?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

export default function StorageManager() {
  const { wsId, isLoading } = useWorkspaceContext()
  const { orgId, userId, allowed } = usePoolAccess()
  // Same query as usePoolAccess, read here only to tell "checking" from "not allowed".
  const members = useQuery({
    ...queries.organizations.members.list(orgId, { limit: 100 }),
    enabled: !!orgId && !!userId,
  })
  return (
    <div className="@container flex min-w-0 flex-1 flex-col gap-4 font-nunito text-sm text-[#14243c] dark:text-foreground [--primary:#0078d4] [--muted-foreground:#465f7c] dark:[--primary:#9addff] dark:[--muted-foreground:#d1dbea] lg:mx-6 lg:mt-1">
      {isLoading || (wsId && members.isPending) ? (
        <LoadingRows label="Loading Storage Manager…" count={3} />
      ) : !wsId ? (
        <PageEmpty message="Select a workspace to manage its storage." />
      ) : !allowed ? (
        <PageError message="Only organization owners and admins can use Storage Manager." />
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
  const [prefill, setPrefill] = useState<TransferPrefill | TransferStart>()
  function transfer(next?: TransferPrefill | TransferStart) {
    setPrefill(next)
    void setTab('transfers')
  }
  const [scanSlot, setScanSlot] = useState<HTMLDivElement | null>(null)
  const overview = useQuery({ ...capacityQueries.overview(wsId), enabled: tab === 'overview' })
  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-[28px] leading-10 font-black tracking-tight max-sm:text-2xl">
          Storage Manager
        </h1>
        {tab === 'cleanup' && <div ref={setScanSlot} className="ml-auto min-w-0 max-w-full" />}
        {tab === 'overview' && overview.isSuccess && !!overview.data.accounts.length && (
          <CheckNow wsId={wsId} accounts={overview.data.accounts} />
        )}
      </header>
      <Tabs
        value={tab}
        onValueChange={(value) => {
          setPrefill(undefined)
          void setTab(value as Tab)
        }}
        className="min-w-0 flex-1 gap-0"
      >
        <TabsList
          variant="line"
          size="sm"
          className="h-auto w-full justify-start gap-x-5 overflow-x-auto [scrollbar-width:none] border-b p-0 [--primary:#0078d4] dark:[--primary:#9addff] @xl:gap-x-8"
        >
          {names.map((name) => {
            const Icon = icons[name]
            return (
              <TabsTrigger
                key={name}
                ref={name === tab ? revealTab : undefined}
                value={name}
                className="min-h-12 flex-none gap-2 px-0 text-[15px] font-extrabold text-muted-foreground data-[state=active]:text-[#0078d4] dark:data-[state=active]:text-blue-300"
              >
                <Icon size={18} />
                {tabs[name]}
              </TabsTrigger>
            )
          })}
        </TabsList>
        <TabsContent
          value="overview"
          className="mt-3.5 min-w-0 flex-1 [--muted-foreground:#465f7c] [--primary:#0078d4] dark:[--muted-foreground:#d1dbea] dark:[--primary:#9addff]"
        >
          {overview.isPending ? (
            <LoadingRows label="Loading storage…" count={4} />
          ) : overview.isError ? (
            <Failure error={overview.error} retry={() => void overview.refetch()} size="page" />
          ) : (
            <Overview
              transfer={transfer}
              rebalance={() => void setTab('rebalance')}
              wsId={wsId}
              data={overview.data}
              cleanup={() => void setTab('cleanup')}
            />
          )}
        </TabsContent>
        <TabsContent value="cleanup" className="mt-6 min-w-0">
          <Cleanup slot={scanSlot} wsId={wsId} owner={owner} transfer={transfer} />
        </TabsContent>
        <TabsContent value="rebalance" className="mt-6 min-w-0">
          <Rebalance wsId={wsId} owner={owner} showTransfers={() => transfer()} />
        </TabsContent>
        <TabsContent value="transfers" className="mt-6 min-w-0">
          <Transfers
            initial={prefill && 'source' in prefill ? prefill : undefined}
            prefill={prefill && 'items' in prefill ? prefill : undefined}
            onPrefillUsed={() => setPrefill(undefined)}
          />
        </TabsContent>
        <TabsContent value="settings" className="mt-6 min-w-0">
          <Settings wsId={wsId} />
        </TabsContent>
      </Tabs>
    </>
  )
}
