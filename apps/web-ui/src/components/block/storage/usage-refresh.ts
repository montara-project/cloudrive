import type { ApiListResponse } from '@cloudrive/shared/types'

import { toastAxiosError } from '@cloudrive/shared/lib'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState, useRef } from 'react'
import { toast } from 'sonner'

import type { Models } from '@/lib/api/models'

import { queries } from '@/lib/api/queries'

import { freshness, staleIds } from './usage'

// Mount once per settled page. Updating snapshots must never refill the batch.
export function useUsageRefresh(
  wsId: string,
  rows: Models.StorageAccount[],
  providers: Models.Provider[],
  syncAt: number
) {
  const client = useQueryClient()
  const [ids] = useState(() =>
    staleIds(rows, providers, (id) => {
      const state = client.getQueryState(queries.storageAccounts.quota(id).queryKey)
      const failed =
        state?.status === 'error'
          ? state.errorUpdatedAt
          : state?.data?.unavailable
            ? state.dataUpdatedAt
            : 0
      return failed >= syncAt ? failed : 0
    })
  )
  const controller = useRef<AbortController | null>(null)
  const [refresh] = useState(
    () =>
      async (id: string, signal: AbortSignal, manual = false, budget?: { remaining: number }) => {
        for (let attempt = 0; attempt < 10 && !signal.aborted; attempt++) {
          if (budget && budget.remaining-- <= 0) return false
          const quota = queries.storageAccounts.quota(id)
          const previous = client.getQueryState(quota.queryKey)
          const data = await client.fetchQuery({
            ...quota,
            retry: false,
            staleTime:
              manual || previous?.data?.unavailable || (previous?.dataUpdatedAt ?? 0) < syncAt
                ? 0
                : freshness,
          })
          if (data.pending) {
            await new Promise((resolve) => setTimeout(resolve, 2000))
            manual = true
            continue
          }
          if (data.unavailable) return false
          const usage = {
            ...data,
            total_bytes: data.total_bytes > 0 ? data.total_bytes : null,
            partial: !!data.partial,
            checked_at: new Date(
              client.getQueryState(quota.queryKey)?.dataUpdatedAt ?? Date.now()
            ).toISOString(),
          }
          client.setQueriesData<ApiListResponse<Models.StorageAccount>>(
            { queryKey: ['storage/accounts', wsId], predicate: (q) => q.queryKey[2] !== 'summary' },
            (old) => {
              if (!old?.data.some((a) => a.id === id)) return old
              return { ...old, data: old.data.map((a) => (a.id === id ? { ...a, usage } : a)) }
            }
          )
          return true
        }
        return false
      }
  )
  useEffect(() => {
    const batch = new AbortController()
    const queue = [...ids]
    const budget = { remaining: 10 }
    let changed = false
    async function worker() {
      while (!batch.signal.aborted && queue.length) {
        const id = queue.shift()!
        if (await refresh(id, batch.signal, false, budget).catch(() => false)) changed = true
      }
    }
    // Allow fast page changes to settle and limit concurrent provider requests.
    const timer = setTimeout(() => {
      void Promise.all([worker(), worker()]).then(() => {
        if (changed)
          void client.invalidateQueries({
            queryKey: queries.storageAccounts.summary(wsId).queryKey,
          })
      })
    }, 350)
    return () => {
      clearTimeout(timer)
      batch.abort()
    }
  }, [client, ids, refresh, wsId])
  useEffect(() => {
    const manual = new AbortController()
    controller.current = manual
    return () => manual.abort()
  }, [])
  return async (id: string) => {
    const signal = controller.current?.signal
    if (!signal) return
    try {
      if (await refresh(id, signal, true)) {
        await client.invalidateQueries({ queryKey: queries.storageAccounts.summary(wsId).queryKey })
      } else if (!signal.aborted) toast.error('Usage unavailable')
    } catch (error) {
      toastAxiosError(error)
    }
  }
}
