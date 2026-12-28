import { AUTH_STORAGE_KEYS } from '@cloudrive/shared/constants'

import { env } from '@/config/env'

import type {
  CreateTransfer,
  Resolution,
  TransferComparison,
  TransferFolder,
  TransferItemFilter,
  TransferItems,
  TransferJob,
  TransferJobs,
  TransferRef,
} from '../dtos/transfer-center'

import { ClientFetchApi } from '../client-fetch'
import { poolField } from '../pool-ref'

const api = new ClientFetchApi({
  baseURL: String(env.API_URL),
  storageKey: AUTH_STORAGE_KEYS.AUTH_STORAGE,
}).default

type Data<T> = { data: T }
const base = (ws: string, path = '') =>
  `/v1/workspaces/${encodeURIComponent(ws)}/manager/transfers${path}`
const job = (ws: string, id: string, path = '') => base(ws, `/${encodeURIComponent(id)}${path}`)

/** A pool goes in its own field and is addressed by path only. */
const wire = (ref: TransferRef) => {
  const pool = poolField(ref.account_id)
  return pool ? { ...pool, id: '', key: ref.key } : ref
}

export const transferCenter = {
  browse: async (ws: string, ref: TransferRef, cursor: string, signal: AbortSignal) =>
    (
      await api.get<Data<TransferFolder>>(base(ws, '/browse'), {
        params: { ...wire(ref), cursor: cursor || undefined },
        signal,
      })
    ).data.data,
  compare: async (ws: string, left: TransferRef, right: TransferRef, signal: AbortSignal) =>
    (
      await api.post<Data<TransferComparison>>(
        base(ws, '/compare'),
        { left: wire(left), right: wire(right) },
        { signal }
      )
    ).data.data,
  create: async (ws: string, body: CreateTransfer) =>
    (await api.post<Data<TransferJob>>(base(ws), { ...body, destination: wire(body.destination) }))
      .data.data,
  list: async (ws: string, status: string, cursor: string, signal: AbortSignal, q = '') =>
    (
      await api.get<Data<TransferJobs>>(base(ws), {
        params: {
          q: q || undefined,
          status: status || undefined,
          limit: 20,
          cursor: cursor || undefined,
        },
        signal,
      })
    ).data.data,
  get: async (ws: string, id: string, signal?: AbortSignal) =>
    (await api.get<Data<TransferJob>>(job(ws, id), { signal })).data.data,
  items: async (
    ws: string,
    id: string,
    filter: TransferItemFilter,
    cursor: string,
    limit: number,
    signal?: AbortSignal
  ) =>
    (
      await api.get<Data<TransferItems>>(job(ws, id, '/items'), {
        params: { filter, limit, cursor: cursor || undefined },
        signal,
      })
    ).data.data,
  resolve: async (ws: string, id: string, plan: string, items: Resolution[]) =>
    (await api.post<Data<TransferJob>>(job(ws, id, '/resolve'), { plan, items })).data.data,
  forceMove: async (ws: string, id: string, plan: string, force_move: boolean) =>
    (await api.post<Data<TransferJob>>(job(ws, id, '/force-move'), { plan, force_move })).data.data,
  approve: async (ws: string, id: string, plan: string, move: boolean, force: boolean) =>
    (
      await api.post<Data<TransferJob>>(job(ws, id, '/approve'), {
        plan,
        confirm_move: move || undefined,
        confirm_force_move: force || undefined,
      })
    ).data.data,
  control: async (ws: string, id: string, action: 'pause' | 'resume' | 'cancel' | 'retry') =>
    (await api.post<Data<TransferJob>>(job(ws, id, `/${action}`), {})).data.data,
  undo: async (ws: string, id: string, idempotency_key: string) =>
    (
      await api.post<Data<TransferJob>>(job(ws, id, '/undo'), {
        idempotency_key,
        confirm_restore: true,
      })
    ).data.data,
  bandwidth: async (ws: string, id: string, bandwidth_bps: number | null) =>
    (await api.patch<Data<TransferJob>>(job(ws, id), { bandwidth_bps })).data.data,
}
