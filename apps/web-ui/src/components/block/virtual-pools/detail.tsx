import { formatBytes } from '@cloudrive/shared/lib'
import { Button, Tabs, TabsContent, TabsList, TabsTrigger } from '@cloudrive/shared/ui'
import { IconArrowLeft, IconFolder, IconSettings, IconTrash, IconUsers } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { PageLoading } from '@/components/block/common/page-status'
import { usePoolAccess } from '@/hooks/use-pool-access'
import { virtualPoolQueries } from '@/lib/api/queries/virtual-pools'

import { isGone, poolOutline, poolTabs, Status } from '../pools/pool-parts'
import { PoolAccounts } from './accounts'
import { DeletePoolDialog } from './delete-dialog'
import { VirtualFiles } from './files'
import { VirtualPoolDialog } from './form'
import { offlineMembers, poolBytes } from './model'
import { Problem, WarningNote } from './problem'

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
      <header className="flex flex-wrap items-center gap-3">
        <Button
          variant="outline"
          size="icon"
          title="All pools"
          aria-label="All pools"
          className="size-9 shrink-0 rounded-[10px] border-border shadow-none max-md:size-11"
          onClick={back}
        >
          <IconArrowLeft />
        </Button>
        <div className="mr-auto min-w-0 flex-[1_1_260px] space-y-1 wrap-anywhere">
          <h1 className="flex flex-wrap items-center gap-3 text-[28px] leading-10 font-black tracking-tight">
            {pool?.name ?? 'Virtual pool'}
            {offline > 0 && <Status ready={false} label={`${offline} offline`} />}
          </h1>
          {pool && (
            <p className="text-muted-foreground tabular-nums">
              {pool.members.length} {pool.members.length === 1 ? 'account' : 'accounts'} ·{' '}
              {formatBytes(poolBytes(pool))} stored
            </p>
          )}
        </div>
        {pool && allowed && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" className={poolOutline} onClick={() => setDialog('settings')}>
              <IconSettings />
              Settings
            </Button>
            <Button variant="outline" className={poolOutline} onClick={() => setDialog('delete')}>
              <IconTrash />
              Delete pool
            </Button>
          </div>
        )}
      </header>
      {offline > 0 && (
        <WarningNote role="alert">
          {offline === 1 ? 'One account does' : `${offline} accounts do`} not respond or{' '}
          {offline === 1 ? 'is' : 'are'} disconnected. Files stored there stay listed, but cannot be
          opened until the connection works again.
        </WarningNote>
      )}
      {query.isPending ? (
        <PageLoading label="Loading pool…" />
      ) : !pool ? (
        <Problem error={query.error} retry={() => void query.refetch()} size="page" />
      ) : (
        <Tabs defaultValue="files" className="min-w-0">
          <TabsList
            variant="line"
            aria-label="Pool view"
            className={poolTabs + ' mb-4 max-sm:[&_svg]:hidden'}
          >
            <TabsTrigger value="files">
              <IconFolder className="size-4" />
              Files
            </TabsTrigger>
            <TabsTrigger value="accounts">
              <IconUsers className="size-4" />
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
