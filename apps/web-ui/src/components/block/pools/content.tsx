import { toastAxiosError } from '@cloudrive/shared/lib'
import { Badge, BusyLabel, Button, Checkbox } from '@cloudrive/shared/ui'
import { IconCircleCheck, IconPlus, IconRefresh } from '@tabler/icons-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { parseAsString, useQueryStates } from 'nuqs'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import type { PoolDisabled } from '@/lib/api/models/pools'

import { PageEmpty, PageError, PageLoading } from '@/components/block/common/page-status'
import PageHeader from '@/components/layout/page-header'
import { useSession } from '@/hooks/use-session'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { poolContentsKey, poolDisabledKey, poolQueries } from '@/lib/api/queries/pools'
import { poolServices } from '@/lib/api/services/pools'

import { useGoogleAccounts } from '../drive/google-accounts'
import { primaryButton } from '../drive/shared-controls'
import { formatRelTime } from '../settings/s3-parts'
import { VirtualPoolDetail } from '../virtual-pools/detail'
import { VirtualPoolList } from '../virtual-pools/list'
import { safePrefix } from '../virtual-pools/model'
import { usePoolContents } from './pool-contents'
import { PoolCreate } from './pool-create'
import { PoolDetail } from './pool-detail'
import { PoolHistory } from './pool-history'
import { PoolList } from './pool-list'
import { formatPoolAutoNotice } from './pool-model'
import { isDenied, Notice, poolHeading, poolOutline } from './pool-parts'
import { isPending } from './pool-queue'
import { PoolSetup } from './pool-setup'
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
    <div className="@container flex min-w-0 flex-col gap-5 text-sm font-nunito text-[#14243c] [--muted-foreground:#465f7c] [--primary:#0078d4] dark:text-foreground dark:[--muted-foreground:#d1dbea] dark:[--primary:#9addff] lg:mx-6 lg:mt-1 lg:-mb-1">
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
          {isLoading ? (
            <PageLoading label="Loading workspace…" />
          ) : (
            <PageEmpty message="Select a workspace to see its pools." />
          )}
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
  const [selected, setSelected] = useState<string[]>([])
  const autoSyncedKey = useRef<string>('')
  const { jobs, queue } = usePoolUploads()
  const show = (id: string | null, view: 'overview' | 'files' | 'history' | null = null) =>
    void navigate({ pool: id, view: id ? view : null, folder: null })
  const list = useQuery({ ...poolQueries.list(wsId), enabled: !pool })
  const contents = usePoolContents(wsId, pool ? [] : (list.data ?? []))
  const disabled = useQuery({ ...poolQueries.disabled(wsId), enabled: !pool && list.isSuccess })
  const google = useGoogleAccounts(wsId)
  const [scanned, setScanned] = useState('')
  const listIsSuccess = list.isSuccess
  const refetchList = list.refetch
  const denied = isDenied(list.error)

  const autoSync = useMutation({
    retry: false,
    mutationFn: (ids: string[] | undefined) => poolServices.auto(wsId, ids),
    onSuccess: (result) => {
      setSelected([])
      setScanned(new Date().toISOString())
      const notice = formatPoolAutoNotice(result)
      setAutoNotice(notice)
      if (result.created > 0) {
        void client.invalidateQueries({ queryKey: poolQueries.list(wsId).queryKey })
        void client.invalidateQueries({ queryKey: poolContentsKey(wsId) })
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
        if (result.created === 0 && !result.empty?.length && !result.partial)
          toast.success('Storage pools are up to date')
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

  const first = list.isSuccess && !list.data.length && !disabled.data?.length && !disabled.isError
  const accounts = google.accounts.filter(
    (a) => !a.settings?.root_folder_id || a.settings.root_folder_id === 'root'
  )
  const connected = accounts.length > 0
  const create = () => setCreating({})
  return (
    <>
      {contents.dialog}
      {!pool && (
        <>
          <h1 className="text-[28px] font-black leading-10 tracking-tight max-sm:text-2xl">
            Storage Pools
          </h1>
          <VirtualPoolList wsId={wsId} open={openVirtual} />
          <header className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <h2 className={poolHeading}>Google shared pools</h2>
              {!first && (
                <p className="mt-1 text-muted-foreground">
                  Use one shared Google Drive folder across several accounts.
                </p>
              )}
            </div>
            {list.isSuccess && !denied && (!first || connected) && (
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  className={poolOutline}
                  variant="outline"
                  disabled={autoSync.isPending}
                  onClick={rescan}
                >
                  <IconRefresh className={autoSync.isPending ? 'animate-spin' : undefined} /> Rescan
                </Button>
                {!first && (
                  <Button className={primaryButton} onClick={create}>
                    <IconPlus />
                    New pool
                  </Button>
                )}
              </div>
            )}
          </header>
        </>
      )}
      {!pool && list.isSuccess && !denied && (autoSync.isPending || autoNotice) && (
        <div
          role="status"
          data-pool-auto-status
          className="rounded-[15px] border bg-card px-4 py-3 text-[13px] text-muted-foreground"
        >
          {autoSync.isPending ? <BusyLabel>Checking shared folders…</BusyLabel> : autoNotice}
        </div>
      )}
      {!pool && list.isSuccess && !!autoSync.data?.empty?.length && (
        <section className="space-y-2 rounded-xl border p-3">
          <h3 className="font-bold">Auto-detected empty folders</h3>
          <p className="text-sm text-muted-foreground">Select folders to add as storage pools.</p>
          <ul className="max-h-60 divide-y overflow-y-auto">
            {autoSync.data.empty.map((item) => (
              <li key={item.folder_id}>
                <label className="flex items-center gap-3 py-2">
                  <Checkbox
                    checked={selected.includes(item.folder_id)}
                    onCheckedChange={(checked) =>
                      setSelected((prev) =>
                        checked
                          ? [...prev, item.folder_id]
                          : prev.filter((id) => id !== item.folder_id)
                      )
                    }
                  />
                  <span className="wrap-anywhere">
                    {item.name}{' '}
                    <span className="text-xs text-muted-foreground">{item.folder_id}</span>
                  </span>
                  <Badge variant="secondary" appearance="light">
                    Empty
                  </Badge>
                </label>
              </li>
            ))}
          </ul>
          <Button
            disabled={!selected.length || autoSync.isPending}
            onClick={() => runAutoSync(selected, { onError: toastAxiosError })}
          >
            Add selected pools ({selected.length})
          </Button>
        </section>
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
        <PageLoading label="Loading pools…" size="section" />
      ) : list.isError ? (
        <Notice error={list.error} retry={() => void list.refetch()} size="section" />
      ) : (
        <>
          {disabled.isError && (
            <Notice error={disabled.error} retry={() => void disabled.refetch()} />
          )}
          {first ? (
            disabled.isPending || google.loading ? (
              <PageLoading label="Loading accounts…" size="section" />
            ) : google.failed ? (
              <PageError
                message="Could not load Google accounts. Reload the page to try again."
                size="section"
              />
            ) : (
              <PoolSetup connected={connected} create={create} />
            )
          ) : (
            <PoolList
              contents={contents}
              pools={list.data}
              disabled={disabled.isError ? [] : (disabled.data ?? [])}
              show={show}
              restore={(candidate) => setCreating({ candidate })}
              scan={
                scanned &&
                autoSync.isSuccess &&
                !autoSync.data.partial && (
                  <span
                    className="flex items-center gap-2 text-[13px] text-muted-foreground py-2"
                    title={new Date(scanned).toLocaleString()}
                  >
                    <IconCircleCheck className="size-4 text-emerald-600" />
                    Scanned {formatRelTime(scanned)}
                  </span>
                )
              }
            />
          )}
          <PoolHistory wsId={wsId} />
        </>
      )}
      {creating && (
        <PoolCreate
          key={creating.candidate?.folder_id ?? 'manual'}
          wsId={wsId}
          accounts={accounts}
          restricted={!!google.accounts.length && !connected}
          failed={google.failed}
          initialCandidate={creating.candidate}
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
