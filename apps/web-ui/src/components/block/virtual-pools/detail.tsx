import { formatBytes } from '@cloudrive/shared/lib'
import {
  Badge,
  BusyLabel,
  Button,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@cloudrive/shared/ui'
import { IconArrowLeft, IconSettings, IconTrash } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { lineTab, lineTabs, outlinePill } from '@/components/layout/page-header'
import { usePoolAccess } from '@/hooks/use-pool-access'
import { virtualPoolQueries } from '@/lib/api/queries/virtual-pools'

import { isGone } from '../pools/pool-parts'
import { PoolAccounts } from './accounts'
import { DeletePoolDialog } from './delete-dialog'
import { VirtualFiles } from './files'
import { VirtualPoolDialog } from './form'
import { offlineMembers, poolBytes } from './model'
import { Problem } from './problem'

export function VirtualPoolDetail({
  wsId,
  poolId,
  prefix,
  open,
  back,
}: {
  wsId: string
  poolId: string
  prefix: string
  open: (prefix: string) => void
  back: () => void
}) {
  const { allowed } = usePoolAccess()
  const query = useQuery(virtualPoolQueries.get(wsId, poolId))
  const [dialog, setDialog] = useState<'settings' | 'delete'>()
  // Data from before the access or the pool went away must not stay on screen.
  const pool = isGone(query.error) ? undefined : query.data
  const offline = pool ? offlineMembers(pool) : 0
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="icon" title="All pools" aria-label="All pools" onClick={back}>
          <IconArrowLeft />
        </Button>
        <div className="min-w-0 flex-1 basis-48">
          <h1 className="text-2xl font-black tracking-tight wrap-anywhere sm:text-[28px]">
            {pool?.name ?? 'Virtual pool'}
          </h1>
          {pool && (
            <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground tabular-nums">
              {pool.members.length} {pool.members.length === 1 ? 'account' : 'accounts'} ·{' '}
              {formatBytes(poolBytes(pool))} stored
              {offline > 0 && (
                <Badge appearance="light" variant="warning" size="sm">
                  {offline} offline
                </Badge>
              )}
            </p>
          )}
        </div>
        {pool && allowed && (
          <>
            <Button variant="outline" className={outlinePill} onClick={() => setDialog('settings')}>
              <IconSettings /> Settings
            </Button>
            <Button
              variant="ghost"
              size="icon"
              title="Delete pool"
              aria-label={`Delete ${pool.name}`}
              onClick={() => setDialog('delete')}
            >
              <IconTrash />
            </Button>
          </>
        )}
      </div>
      {offline > 0 && (
        <p role="alert" className="rounded-[14px] border border-border p-3">
          {offline === 1 ? 'One account does' : `${offline} accounts do`} not respond or{' '}
          {offline === 1 ? 'is' : 'are'} disconnected. Files stored there stay listed, but cannot be
          opened until the connection works again.
        </p>
      )}
      {query.isPending ? (
        <BusyLabel>Loading pool…</BusyLabel>
      ) : !pool ? (
        <Problem error={query.error} retry={() => void query.refetch()} />
      ) : (
        <Tabs defaultValue="files" className="min-w-0">
          <TabsList variant="line" size="sm" className={lineTabs}>
            <TabsTrigger value="files" className={lineTab}>
              Files
            </TabsTrigger>
            <TabsTrigger value="accounts" className={lineTab}>
              Accounts and rules
            </TabsTrigger>
          </TabsList>
          <TabsContent value="files">
            <VirtualFiles wsId={wsId} pool={pool} prefix={prefix} open={open} />
          </TabsContent>
          <TabsContent value="accounts">
            <PoolAccounts pool={pool} />
          </TabsContent>
        </Tabs>
      )}
      {pool && dialog === 'settings' && (
        <VirtualPoolDialog wsId={wsId} pool={pool} close={() => setDialog(undefined)} />
      )}
      <DeletePoolDialog
        wsId={wsId}
        pool={dialog === 'delete' ? pool : undefined}
        close={() => setDialog(undefined)}
        deleted={back}
      />
    </>
  )
}
