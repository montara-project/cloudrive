import { toastAxiosError } from '@cloudrive/shared/lib'
import { BusyLabel, Button } from '@cloudrive/shared/ui'
import {
  IconFolder,
  IconHistory,
  IconLayoutDashboard,
  IconPlus,
  IconRefresh,
} from '@tabler/icons-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { parseAsString, useQueryStates } from 'nuqs'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import type { PoolDisabled } from '@/lib/api/models/pools'

import PageHeader from '@/components/layout/page-header'
import { useSession } from '@/hooks/use-session'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { poolDisabledKey, poolQueries } from '@/lib/api/queries/pools'
import { poolServices } from '@/lib/api/services/pools'

import { VirtualPoolDetail } from '../virtual-pools/detail'
import { VirtualPoolList } from '../virtual-pools/list'
import { safePrefix } from '../virtual-pools/model'
import { PoolCreate } from './pool-create'
import { PoolDetail } from './pool-detail'
import { PoolDisabledList } from './pool-disabled'
import { PoolHistory } from './pool-history'
import { formatPoolAutoNotice } from './pool-model'
import { Capacity, HealthBadge, isDenied, Notice } from './pool-parts'
import { isPending } from './pool-queue'
import { usePoolUploads } from './pool-upload-context'

export default function PoolsContent() {
  const { wsId, isLoading } = useWorkspaceContext()
  const [{ vpool, prefix }, navigate] = useQueryStates(
    { vpool: parseAsString, prefix: parseAsString },
    { history: 'push' }
  )
  const showVirtual = (id: string | null, folder = '') =>
    void navigate({ vpool: id, prefix: folder || null })
  return (
    <div className="@container flex min-w-0 flex-col gap-4 text-sm">
      {wsId && vpool ? (
        <VirtualPoolDetail
          key={`${wsId}:${vpool}`}
          wsId={wsId}
          poolId={vpool}
          prefix={safePrefix(prefix)}
          open={(folder) => showVirtual(vpool, folder)}
          back={() => showVirtual(null)}
        />
      ) : wsId ? (
        <Pools key={wsId} wsId={wsId} openVirtual={(id) => showVirtual(id)} />
      ) : (
        <>
          <PageHeader title="Storage Pools" />
          <p>{isLoading ? 'Loading workspace…' : 'Select a workspace to see its pools.'}</p>
        </>
      )}
    </div>
  )
}

function Pools({ wsId, openVirtual }: { wsId: string; openVirtual: (id: string) => void }) {
  const client = useQueryClient()
  const session = useSession()
  const userId = session.data?.user.id ?? ''
  const [{ pool }, navigate] = useQueryStates(
    { pool: parseAsString, view: parseAsString, folder: parseAsString },
    { history: 'push' }
  )
  const [creating, setCreating] = useState<{ candidate?: PoolDisabled }>()
  const [autoNotice, setAutoNotice] = useState<string | null>(null)
  const autoSyncedKey = useRef<string>('')
  const { jobs, queue } = usePoolUploads()
  const show = (id: string | null, view: 'overview' | 'files' | 'history' | null = null) =>
    void navigate({ pool: id, view: id ? view : null, folder: null })
  const list = useQuery({ ...poolQueries.list(wsId), enabled: !pool })
  const listIsSuccess = list.isSuccess
  const refetchList = list.refetch
  const denied = isDenied(list.error)

  const autoSync = useMutation({
    retry: false,
    mutationFn: () => poolServices.auto(wsId),
    onSuccess: (result) => {
      const notice = formatPoolAutoNotice(result)
      setAutoNotice(notice)
      if (result.created > 0) {
        void client.invalidateQueries({ queryKey: poolQueries.list(wsId).queryKey })
        void client.invalidateQueries({ queryKey: poolDisabledKey(wsId) })
        toast.success(notice ?? 'Virtual drives updated')
      }
    },
  })
  const runAutoSync = autoSync.mutate

  // Auto-sync once per visit to the Storage Pools list (never loops on focus/refetch).
  useEffect(() => {
    if (pool || !listIsSuccess || denied || !userId) return
    const key = `${wsId}:${userId}`
    if (autoSyncedKey.current === key) return
    autoSyncedKey.current = key
    runAutoSync(undefined, {
      onError: (error) => {
        if (isDenied(error)) {
          client.removeQueries({ queryKey: poolDisabledKey(wsId) })
          void refetchList()
        }
        // Harmless background failures stay quiet on automatic visit.
      },
    })
  }, [client, denied, listIsSuccess, pool, refetchList, runAutoSync, userId, wsId])

  const rescan = () => {
    setAutoNotice(null)
    runAutoSync(undefined, {
      onSuccess: (result) => {
        if (result.created === 0 && !result.partial) toast.success('Virtual drives are up to date')
      },
      onError: (error) => {
        if (isDenied(error)) {
          client.removeQueries({ queryKey: poolDisabledKey(wsId) })
          void list.refetch()
          return
        }
        toastAxiosError(error)
      },
    })
  }

  const actions = !pool && list.isSuccess && !denied && (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={autoSync.isPending}
        onClick={rescan}
      >
        <IconRefresh className={autoSync.isPending ? 'animate-spin' : undefined} />
        Rescan
      </Button>
      <Button variant="outline" size="sm" onClick={() => setCreating({})}>
        <IconPlus />
        New shared pool
      </Button>
    </div>
  )

  return (
    <>
      {!pool && (
        <PageHeader
          title="Storage Pools"
          description="Combine accounts from any provider, or use one shared Google Drive folder across accounts."
        />
      )}
      {!pool && <VirtualPoolList wsId={wsId} open={openVirtual} />}
      {!pool && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-base font-semibold">Google shared pools</h2>
            <p className="text-xs text-muted-foreground">
              One shared Google Drive folder, used by several accounts.
            </p>
          </div>
          {actions}
        </div>
      )}
      {!pool && list.isSuccess && !denied && (autoSync.isPending || autoNotice) && (
        <div
          role="status"
          data-pool-auto-status
          className="rounded-xl border bg-card px-3 py-2 text-xs text-muted-foreground"
        >
          {autoSync.isPending ? <BusyLabel>Checking shared folders…</BusyLabel> : autoNotice}
        </div>
      )}
      {pool ? (
        <PoolDetail
          key={pool}
          wsId={wsId}
          poolId={pool}
          busy={jobs.some(
            (job) => job.poolId === pool && (isPending(job) || job.state === 'interrupted')
          )}
          back={() => show(null)}
          upload={(files, target) => void queue?.add(files, target)}
        />
      ) : list.isPending ? (
        <BusyLabel>Loading pools…</BusyLabel>
      ) : list.isError ? (
        <Notice error={list.error} retry={() => void list.refetch()} />
      ) : list.data.length ? (
        <ul className="grid gap-3 @2xl:grid-cols-2">
          {list.data.map((item) => (
            <li
              key={item.id}
              data-pool-id={item.id}
              className="flex min-w-0 flex-col rounded-2xl border bg-card transition-colors hover:border-primary/30"
            >
              <button
                type="button"
                onClick={() => show(item.id, 'files')}
                className="flex-1 cursor-pointer space-y-3 rounded-t-2xl p-4 text-left transition-colors hover:bg-accent/40 focus-visible:ring-2"
              >
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0 text-base font-semibold wrap-anywhere">{item.name}</span>
                  <HealthBadge health={item.health} />
                </span>
                <span className="block text-xs text-muted-foreground wrap-anywhere">
                  {item.folder_name} · {item.members.length}{' '}
                  {item.members.length === 1 ? 'account' : 'accounts'}
                </span>
                <Capacity value={item.capacity} label={`Storage used by ${item.name}`} />
              </button>
              <div className="flex flex-wrap items-center gap-1 border-t px-2 py-1.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 text-xs"
                  onClick={() => show(item.id, 'files')}
                >
                  <IconFolder className="size-3.5" />
                  Files
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 text-xs"
                  onClick={() => show(item.id, 'overview')}
                >
                  <IconLayoutDashboard className="size-3.5" />
                  Overview
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 text-xs"
                  onClick={() => show(item.id, 'history')}
                >
                  <IconHistory className="size-3.5" />
                  History
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">
          No shared pools yet. Share a Google Drive folder as Editor or use New shared pool to add
          one manually.
        </p>
      )}
      {!pool && list.isSuccess && !denied && (
        <PoolDisabledList wsId={wsId} onRestore={(item) => setCreating({ candidate: item })} />
      )}
      {!pool && list.isSuccess && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Recent activity</h2>
          <PoolHistory wsId={wsId} />
        </section>
      )}
      {creating && (
        <PoolCreate
          key={creating.candidate?.folder_id ?? 'manual'}
          wsId={wsId}
          initialCandidate={
            creating.candidate
              ? {
                  folder_id: creating.candidate.folder_id,
                  name: creating.candidate.name,
                  owner: null,
                }
              : undefined
          }
          close={() => setCreating(undefined)}
          created={(created) => {
            setCreating(undefined)
            show(created.id, 'files')
          }}
        />
      )}
    </>
  )
}
