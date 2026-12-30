import {
  infiniteQueryOptions,
  queryOptions,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query'

import type {
  ConflictAction,
  CreateTransfer,
  Resolution,
  TransferItemFilter,
  TransferJob,
  TransferRef,
} from '../dtos/transfer-center'

import { transferCenter } from '../services/transfer-center'

const key = (ws: string, ...rest: unknown[]) => ['transfer-center', ws, ...rest]
const working = new Set(['scanning', 'queued', 'running'])
export const isRestoring = ({ undo }: Pick<TransferJob, 'undo'>) =>
  undo?.status === 'queued' ||
  undo?.status === 'running' ||
  (undo?.status === 'canceled' && !undo.finished_at)
// A canceled job ends only after the worker has closed its open uploads.
export const isWorking = (job: Pick<TransferJob, 'status' | 'finished_at' | 'undo'>) =>
  working.has(job.status) || (job.status === 'canceled' && !job.finished_at) || isRestoring(job)

// Roles and provider access can change at any time, so nothing outlives the view.
const live = { retry: false, staleTime: 0, gcTime: 0 } as const
const quiet = { ...live, refetchOnWindowFocus: false } as const
const next = (page: { next: string }) => page.next || undefined

export const transferQueries = {
  browse: (ws: string, ref: TransferRef) =>
    infiniteQueryOptions({
      ...quiet,
      enabled: !!ref.account_id,
      queryKey: key(ws, 'browse', ref),
      initialPageParam: '',
      queryFn: ({ pageParam, signal }) => transferCenter.browse(ws, ref, pageParam, signal),
      getNextPageParam: next,
    }),
  compare: (ws: string, left: TransferRef, right: TransferRef) =>
    queryOptions({
      ...quiet,
      queryKey: key(ws, 'compare', left, right),
      queryFn: ({ signal }) => transferCenter.compare(ws, left, right, signal),
    }),
  /** One page, so polling costs one request however far back the history goes. */
  jobs: (ws: string, status: string, cursor: string, q = '') =>
    queryOptions({
      ...live,
      queryKey: key(ws, 'jobs', status, cursor, ...(q ? [q] : [])),
      queryFn: ({ signal }) => transferCenter.list(ws, status, cursor, signal, q),
      // Slow polling still picks up jobs that another admin or a rebalance starts.
      refetchInterval: ({ state }) => (state.data?.jobs.some(isWorking) ? 2000 : 15_000),
    }),
  job: (ws: string, id: string) =>
    queryOptions({
      ...live,
      queryKey: key(ws, 'job', id),
      queryFn: ({ signal }) => transferCenter.get(ws, id, signal),
      refetchInterval: ({ state }) => (state.data && isWorking(state.data) ? 2000 : false),
    }),
  items: (ws: string, id: string, filter: TransferItemFilter, plan: string, cursor: string) =>
    queryOptions({
      ...quiet,
      // A new plan can change every row, so it is part of the identity.
      queryKey: key(ws, 'items', id, filter, plan, cursor),
      queryFn: ({ signal }) => transferCenter.items(ws, id, filter, cursor, 50, signal),
    }),
}

/** Answers every open conflict. Each answer returns a new plan, which the next one must echo. */
export async function resolveAll(ws: string, job: TransferJob, action: ConflictAction) {
  const open: Resolution[] = []
  let cursor = ''
  do {
    const page = await transferCenter.items(ws, job.id, 'conflicts', cursor, 200)
    for (const item of page.items) {
      // Unsupported items are already skipped, and the server refuses choices for them.
      if (item.action !== 'ask' || item.status !== 'pending') continue
      // Only a folder meeting a folder can merge; anything else keeps both.
      const allowed = action !== 'merge' || item.conflict === 'folder'
      open.push({ id: item.id, action: allowed ? action : 'rename' })
    }
    cursor = page.next
  } while (cursor)
  let current = job
  for (let i = 0; i < open.length; i += 200)
    current = await transferCenter.resolve(ws, job.id, current.plan, open.slice(i, i + 200))
  return current
}

export function useTransferMutations(ws: string) {
  const client = useQueryClient()
  const saved = (job: TransferJob) => {
    client.setQueryData(transferQueries.job(ws, job.id).queryKey, job)
    void client.invalidateQueries({ queryKey: key(ws, 'jobs') })
  }
  // A 409 means this screen is behind the server. Load the current state.
  const failed = () => {
    void client.invalidateQueries({ queryKey: key(ws, 'job') })
    void client.invalidateQueries({ queryKey: key(ws, 'items') })
    void client.invalidateQueries({ queryKey: key(ws, 'jobs') })
  }
  const shared = { retry: false, onSuccess: saved, onError: failed }
  return {
    create: useMutation({
      ...shared,
      mutationFn: (body: CreateTransfer) => transferCenter.create(ws, body),
    }),
    resolve: useMutation({
      ...shared,
      mutationFn: ({ job, items }: { job: TransferJob; items: Resolution[] | ConflictAction }) =>
        typeof items === 'string'
          ? resolveAll(ws, job, items)
          : transferCenter.resolve(ws, job.id, job.plan, items),
    }),
    approve: useMutation({
      ...shared,
      mutationFn: (job: TransferJob) =>
        transferCenter.approve(ws, job.id, job.plan, job.operation === 'move', !!job.force_move),
    }),
    forceMove: useMutation({
      ...shared,
      mutationFn: ({ job, on }: { job: TransferJob; on: boolean }) =>
        transferCenter.forceMove(ws, job.id, job.plan, on),
    }),
    control: useMutation({
      ...shared,
      mutationFn: (v: { id: string; action: 'pause' | 'resume' | 'cancel' | 'retry' }) =>
        transferCenter.control(ws, v.id, v.action),
    }),
    undo: useMutation({
      ...shared,
      mutationFn: (v: { id: string; key: string }) => transferCenter.undo(ws, v.id, v.key),
    }),
    bandwidth: useMutation({
      ...shared,
      mutationFn: (v: { id: string; bps: number | null }) =>
        transferCenter.bandwidth(ws, v.id, v.bps),
    }),
  }
}

/** Finished transfers change folders and quotas shown across the app. */
export function useRefreshFolders(ws: string) {
  const client = useQueryClient()
  return () => {
    for (const queryKey of [
      ['manager', ws, 'capacity'],
      key(ws, 'browse'),
      key(ws, 'compare'),
      key(ws, 'items'),
      ['drive', ws],
      ['s3/recent-files', ws],
      ['storage/accounts', ws],
      ['virtual-pools', ws],
      ['pools', ws],
      ['storage/accounts/quota'],
    ])
      void client.invalidateQueries({ queryKey })
  }
}
