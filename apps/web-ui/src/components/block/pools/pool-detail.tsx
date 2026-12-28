import { SimpleAlertDialog } from '@cloudrive/shared/block'
import { toastAxiosError } from '@cloudrive/shared/lib'
import { BusyLabel, Button, Tabs, TabsContent, TabsList, TabsTrigger } from '@cloudrive/shared/ui'
import { IconArrowLeft, IconPencil, IconRefresh, IconTrash } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { parseAsString, parseAsStringLiteral, useQueryStates } from 'nuqs'
import { useState } from 'react'
import { toast } from 'sonner'

import { poolQueries, usePoolMutations } from '@/lib/api/queries/pools'

import type { PoolTarget } from './pool-queue'

import { PoolEdit } from './pool-edit'
import { PoolFiles } from './pool-files'
import { PoolHistory } from './pool-history'
import { PoolOverview } from './pool-overview'
import { HealthBadge, isGone, Notice } from './pool-parts'

const views = ['overview', 'files', 'history'] as const

type Props = {
  wsId: string
  poolId: string
  busy: boolean
  back: () => void
  upload: (files: File[], target: PoolTarget) => void
}

export function PoolDetail({ wsId, poolId, busy, back, upload }: Props) {
  const [{ view, folder }, navigate] = useQueryStates(
    { view: parseAsStringLiteral(views).withDefault('overview'), folder: parseAsString },
    { history: 'push' }
  )
  const [dialog, setDialog] = useState<'edit' | 'delete'>()
  const query = useQuery(poolQueries.get(wsId, poolId))
  const { refresh, remove } = usePoolMutations(wsId, poolId)
  const pool = query.data
  return (
    <div className="space-y-4">
      <Button variant="ghost" size="sm" onClick={back}>
        <IconArrowLeft />
        All pools
      </Button>
      {query.isPending ? (
        <BusyLabel>Checking accounts…</BusyLabel>
      ) : !pool || isGone(query.error) ? (
        <Notice error={query.error} retry={() => void query.refetch()} />
      ) : (
        <>
          {query.isError && (
            <div>
              <p>Showing the last known status.</p>
              <Notice error={query.error} retry={() => void query.refetch()} />
            </div>
          )}
          <header className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1 wrap-anywhere">
              <h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold">
                {pool.name} <HealthBadge health={pool.health} />
              </h1>
              <p className="text-xs text-muted-foreground">
                Google Drive{pool.name !== pool.folder_name && ` · ${pool.folder_name}`}
                {pool.folder_owner && ` · ${pool.folder_owner.email || pool.folder_owner.name}`}
              </p>
            </div>
            {view === 'overview' && (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  disabled={refresh.isPending}
                  onClick={() => refresh.mutate(undefined, { onError: toastAxiosError })}
                >
                  <IconRefresh className={refresh.isPending ? 'animate-spin' : undefined} />
                  Refresh status
                </Button>
                <Button variant="outline" onClick={() => setDialog('edit')}>
                  <IconPencil />
                  Edit pool
                </Button>
                <Button
                  variant="outline"
                  disabled={busy || remove.isPending}
                  title={busy ? 'Finish or cancel uploads first' : undefined}
                  onClick={() => setDialog('delete')}
                >
                  <IconTrash />
                  Disable pool
                </Button>
              </div>
            )}
          </header>
          <Tabs
            value={view}
            onValueChange={(value) =>
              void navigate({ view: views.find((v) => v === value) ?? null, folder: null })
            }
          >
            <TabsList variant="line" className="mb-4">
              <TabsTrigger value="overview">Overview</TabsTrigger>
              <TabsTrigger value="files">Files</TabsTrigger>
              <TabsTrigger value="history">History</TabsTrigger>
            </TabsList>
            <TabsContent value="overview">
              <PoolOverview wsId={wsId} pool={pool} />
            </TabsContent>
            <TabsContent value="files">
              <PoolFiles
                wsId={wsId}
                pool={pool}
                folder={folder}
                open={(next) => void navigate({ folder: next })}
                upload={upload}
              />
            </TabsContent>
            <TabsContent value="history">
              <PoolHistory wsId={wsId} poolId={poolId} />
            </TabsContent>
          </Tabs>
          {dialog === 'edit' && (
            <PoolEdit wsId={wsId} pool={pool} close={() => setDialog(undefined)} />
          )}
          <SimpleAlertDialog
            title={`Disable ${pool.name}?`}
            description="This removes the pool from Cloudrive only and stops auto-sync from re-adding it. No Google Drive folders, files, or sharing permissions are changed. You can restore it anytime from Disabled pools."
            open={dialog === 'delete'}
            onOpenChange={() => setDialog(undefined)}
            confirmText="Disable pool"
            onConfirm={() =>
              remove.mutate(undefined, {
                onSuccess: () => {
                  toast.success('Pool disabled. Google Drive files were not changed.')
                  back()
                },
                onError: toastAxiosError,
              })
            }
          />
        </>
      )}
    </div>
  )
}
