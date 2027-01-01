import { SimpleAlertDialog } from '@cloudrive/shared/block'
import { toastAxiosError } from '@cloudrive/shared/lib'
import { Button, Tabs, TabsContent, TabsList, TabsTrigger } from '@cloudrive/shared/ui'
import {
  IconArrowLeft,
  IconPencil,
  IconRefresh,
  IconBan,
  IconFolder,
  IconHistory,
  IconLayoutDashboard,
} from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { parseAsString, parseAsStringLiteral, useQueryStates } from 'nuqs'
import { useState } from 'react'
import { toast } from 'sonner'

import { PageLoading } from '@/components/block/common/page-status'
import { poolQueries, usePoolMutations } from '@/lib/api/queries/pools'

import type { PoolTarget } from './pool-queue'

import { GoogleAccount } from '../drive/shared-controls'
import { PoolEdit } from './pool-edit'
import { PoolFiles } from './pool-files'
import { PoolHistory } from './pool-history'
import { PoolOverview } from './pool-overview'
import { HealthBadge, isGone, Notice, poolOutline, poolTabs } from './pool-parts'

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
  const [actions, setActions] = useState<HTMLDivElement | null>(null)
  const [dialog, setDialog] = useState<'edit' | 'delete'>()
  const query = useQuery(poolQueries.get(wsId, poolId))
  const { refresh, remove } = usePoolMutations(wsId, poolId)
  const pool = query.data
  const backButton = (
    <Button
      variant="outline"
      size="icon"
      title="All pools"
      aria-label="All pools"
      className="size-9 shrink-0 rounded-[10px] shadow-none border-border max-md:size-11"
      onClick={back}
    >
      <IconArrowLeft />
    </Button>
  )
  return (
    <div className="space-y-5">
      {(!pool || isGone(query.error)) && backButton}
      {query.isPending ? (
        <PageLoading label="Checking accounts…" />
      ) : !pool || isGone(query.error) ? (
        <Notice error={query.error} retry={() => void query.refetch()} size="page" />
      ) : (
        <>
          {query.isError && (
            <div>
              <p>Showing the last known status.</p>
              <Notice error={query.error} retry={() => void query.refetch()} />
            </div>
          )}
          <header className="flex flex-wrap items-center gap-3">
            {backButton}
            <div className="min-w-0 mr-auto flex-[1_1_260px] space-y-1 wrap-anywhere">
              <h1 className="flex flex-wrap items-center gap-3 text-[28px] leading-10 font-black tracking-tight">
                {pool.name} <HealthBadge health={pool.health} />
              </h1>
              <div className="flex flex-wrap items-center gap-2">
                <GoogleAccount name={pool.folder_name} />
                {pool.folder_owner && (
                  <span className="text-muted-foreground">
                    · Owned by {pool.folder_owner.email || pool.folder_owner.name}
                  </span>
                )}
              </div>
            </div>
            {view === 'files' && <div ref={setActions} className="flex flex-wrap gap-2" />}
            {view === 'overview' && (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  className={poolOutline}
                  disabled={refresh.isPending}
                  onClick={() => refresh.mutate(undefined, { onError: toastAxiosError })}
                >
                  <IconRefresh className={refresh.isPending ? 'animate-spin' : undefined} />
                  Refresh status
                </Button>
                <Button variant="outline" className={poolOutline} onClick={() => setDialog('edit')}>
                  <IconPencil />
                  Edit pool
                </Button>
                <Button
                  variant="outline"
                  className={poolOutline}
                  disabled={busy || remove.isPending}
                  title={busy ? 'Finish or cancel uploads first' : undefined}
                  onClick={() => setDialog('delete')}
                >
                  <IconBan />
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
            <TabsList
              variant="line"
              aria-label="Pool view"
              className={poolTabs + ' mb-4 max-sm:justify-between max-sm:[&_svg]:hidden'}
            >
              <TabsTrigger value="overview">
                <IconLayoutDashboard className="size-4" />
                Overview
              </TabsTrigger>
              <TabsTrigger value="files">
                <IconFolder className="size-4" />
                Files
              </TabsTrigger>
              <TabsTrigger value="history">
                <IconHistory className="size-4" />
                History
              </TabsTrigger>
            </TabsList>
            <TabsContent value="overview">
              <PoolOverview wsId={wsId} pool={pool} />
            </TabsContent>
            <TabsContent value="files">
              <PoolFiles
                wsId={wsId}
                pool={pool}
                actions={actions}
                overview={() => void navigate({ view: 'overview', folder: null })}
                folder={folder}
                open={(next) => void navigate({ folder: next })}
                upload={upload}
              />
            </TabsContent>
            <TabsContent value="history">
              <PoolHistory wsId={wsId} pool={pool} />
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
