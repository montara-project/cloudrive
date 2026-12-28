import { useQuery, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { useEffect } from 'react'

import type { CategoryFilters, SyncMonitor } from '@/lib/api/services/types/s3'

import { readMonitor, snapshot } from '@/components/layout/sync-stream'
import { categoryRefresh } from '@/lib/api/queries/category-refresh'
import { driveQueries } from '@/lib/api/queries/drive'
import { services } from '@/lib/api/services'

import { sessionQuery } from './use-session'

export type { SyncAccount, SyncMonitor } from '@/lib/api/services/types/s3'

function status(error: unknown) {
  return isAxiosError(error) ? error.response?.status : undefined
}

const denied = (error: unknown) => [401, 403, 404].includes(status(error) ?? 0)
const key = (user: string, ws: string) => ['sync-monitor', user, ws] as const

function useMonitorQuery(ws: string) {
  const user = useQuery({ ...sessionQuery(), enabled: false }).data?.user.id ?? ''
  const query = useQuery({
    queryKey: key(user, ws),
    enabled: false,
    retry: false,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      if (!user || !ws) return null
      try {
        return snapshot((await services.s3.drive.syncMonitor(ws, signal)).data)
      } catch (error) {
        if (denied(error)) return null
        throw error
      }
    },
  })
  return { user, query }
}

export function useSyncMonitor(wsId: string) {
  const { query } = useMonitorQuery(wsId)
  return { ...query, data: query.data ?? undefined, isError: query.isError || query.data === null }
}

// Only SidebarLayout owns the transport. Other observers share snapshots and
// can explicitly refresh the same cache after a control action.
export function useSyncFeed(ws: string) {
  const client = useQueryClient()
  const {
    user,
    query: { refetch, data },
  } = useMonitorQuery(ws)
  const revoked = data === null
  useEffect(() => {
    if (!user || !ws) return
    const queryKey = key(user, ws)
    if (revoked) {
      void client.resetQueries({ queryKey: ['drive', ws, 'categories'] })
      return
    }
    let request: AbortController | undefined
    let timer: ReturnType<typeof setTimeout>
    let attempts = 0
    const stop = () => {
      clearTimeout(timer)
      request?.abort()
      request = undefined
    }
    const revoke = () => {
      stop()
      void client.cancelQueries({ queryKey })
      client.setQueryData(queryKey, null)
    }
    async function connect() {
      if (document.hidden) return
      const current = new AbortController()
      request = current
      const heartbeat = () => {
        clearTimeout(timer)
        timer = setTimeout(() => current.abort(), 20000)
      }
      heartbeat()
      const start = Date.now()
      try {
        const response = await services.s3.drive.categoryStream(ws, { monitor: 1 }, current.signal)
        if (!String(response.headers['content-type']).includes('text/event-stream'))
          throw new Error('Stream unavailable')
        const result = await readMonitor(response.data, heartbeat, (value) => {
          if (current.signal.aborted) return
          // A slower HTTP refresh must not overwrite a newer role or status.
          if (client.isFetching({ queryKey })) void client.cancelQueries({ queryKey })
          client.setQueryData(queryKey, value)
        })
        if (result === 'revoked' && request === current) {
          return revoke()
        }
        if (Date.now() - start > 30000) attempts = 0
      } catch (error) {
        if (request !== current) return
        if (denied(error)) {
          return revoke()
        }
        if (status(error) === 429) attempts = 2
      }
      if (request !== current) return
      clearTimeout(timer)
      current.abort()
      attempts++
      if (attempts < 3) {
        timer = setTimeout(connect, 1000 * 2 ** attempts)
        return
      }
      // Limit fallback to four polls, 30 seconds apart, before trying SSE again.
      async function poll() {
        const result = await refetch({ cancelRefetch: false })
        if (request !== current || result.data === null) return
        if (++attempts >= 7) {
          attempts = 0
          timer = setTimeout(connect, 30000)
        } else timer = setTimeout(poll, 30000)
      }
      void poll()
    }
    const visibility = () => {
      stop()
      if (!document.hidden) void connect()
    }
    document.addEventListener('visibilitychange', visibility)
    const unsubscribe = client.getQueryCache().subscribe((event) => {
      if (event.type === 'removed' && event.query.queryKey[0] === 'session') {
        document.removeEventListener('visibilitychange', visibility)
        stop()
      }
    })
    void connect()
    return () => {
      unsubscribe()
      document.removeEventListener('visibilitychange', visibility)
      stop()
    }
  }, [client, user, ws, refetch, revoked])
  return data
}

// Keep the existing cursor and completion coalescing. Filtered counts must
// come from the scoped endpoint, never from the workspace-wide snapshot.
export function useMonitoredCategories(
  ws: string,
  { category, q, accounts, providers, source, drive_id, pool_id }: CategoryFilters,
  enabled: boolean
) {
  const client = useQueryClient()
  const { user } = useMonitorQuery(ws)
  useEffect(() => {
    if (!enabled || !user) return
    const params = { accounts, providers, source, drive_id, pool_id }
    const { queryKey } = driveQueries.categories(ws, { category, q, ...params })
    const scoped = !!(accounts || providers || source || drive_id || pool_id)
    const listing = categoryRefresh(client, queryKey)
    const controller = new AbortController()
    const { signal } = controller
    let timer: ReturnType<typeof setTimeout>
    let busy = false
    let pending = false
    async function refresh() {
      busy = true
      pending = false
      try {
        const { data } = await services.s3.drive.categoryStatus(ws, params, signal)
        if (!signal.aborted) listing.update(data)
      } catch (error) {
        if (signal.aborted) return
        if (denied(error)) {
          void client.resetQueries({ queryKey, exact: true })
          return
        }
        pending = !document.hidden
      } finally {
        if (!signal.aborted)
          timer = setTimeout(() => {
            busy = false
            if (pending && !document.hidden) void refresh()
          }, 5000)
      }
    }
    const monitor = client.getQueryCache().find<SyncMonitor>({ queryKey: key(user, ws) })
    const update = () => {
      const data = monitor?.state.data
      if (!data) return
      if (scoped) {
        if (busy) pending = true
        else void refresh()
      } else {
        const {
          indexing,
          indexing_accounts,
          indexed_accounts,
          total_accounts,
          sources,
          failed_accounts,
          partial,
        } = data
        listing.update({
          indexing,
          indexing_accounts,
          indexed_accounts,
          total_accounts,
          sources,
          failed_accounts,
          partial,
        })
      }
    }
    // Replaying an older snapshot can repeatedly reset a freshly loaded
    // listing containing a new source. Scoped updates always fetch fresh data.
    const listedAt = client.getQueryState(queryKey)?.dataUpdatedAt ?? 0
    if (scoped || (monitor?.state.dataUpdatedAt ?? 0) > listedAt) update()
    const unsubscribe = client.getQueryCache().subscribe((event) => {
      if (event.query === monitor && event.type === 'updated' && event.action.type === 'success')
        update()
    })
    return () => {
      unsubscribe()
      controller.abort()
      clearTimeout(timer)
      listing.cancel()
    }
  }, [client, user, ws, category, q, accounts, providers, source, drive_id, pool_id, enabled])
}
