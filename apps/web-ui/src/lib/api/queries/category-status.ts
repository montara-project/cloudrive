import { useQueryClient, type InfiniteData } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { useEffect } from 'react'

import type { CategoryFilters, CategoryPage, CategoryStatus } from '../services/types/s3'

import { services } from '../services'
import { readCategoryStream } from '../services/category-stream'
import { driveQueries } from './drive'

export function useCategoryStatus(
  wsId: string,
  { category, q, accounts, providers }: CategoryFilters,
  enabled: boolean
) {
  const client = useQueryClient()
  useEffect(() => {
    if (!enabled) return
    const { queryKey } = driveQueries.categories(wsId, { category, q, accounts, providers })
    let stopped = false
    let request: AbortController
    let timer: ReturnType<typeof setTimeout>
    let failures = 0
    const refresh = () => {
      if (stopped) return
      stopped = true
      // Drop stale pages on revocation and restart pagination on completion.
      void client.resetQueries({ queryKey, exact: true })
    }
    const update = (status: CategoryStatus) => {
      if (stopped || request.signal.aborted) return
      if (!status.indexing) {
        refresh()
        return
      }
      client.setQueryData<InfiniteData<CategoryPage>>(queryKey, (old) => {
        const page = old?.pages.at(-1)
        if (!old || !page?.metadata.indexing) return old
        return {
          ...old,
          pages: [
            ...old.pages.slice(0, -1),
            { ...page, metadata: { ...page.metadata, ...status } },
          ],
        }
      })
    }
    async function connect() {
      if (stopped) return
      request = new AbortController()
      const heartbeat = () => {
        clearTimeout(timer)
        timer = setTimeout(() => request.abort(), 15000)
      }
      heartbeat()
      const start = Date.now()
      const poll = failures >= 3
      try {
        const source = services.s3.drive
        const params = { accounts, providers }
        if (poll) {
          const { data } = await source.categoryStatus(wsId, params, request.signal)
          if (typeof data.indexing === 'boolean') update(data)
        } else {
          const response = await source.categoryStream(wsId, params, request.signal)
          if (!String(response.headers['content-type']).includes('text/event-stream'))
            throw new Error('Stream unavailable')
          const result = await readCategoryStream(response.data, heartbeat, update)
          if (result === 'revoked') refresh()
          if (Date.now() - start > 30000) failures = 0
        }
      } catch (error) {
        if (isAxiosError(error) && [401, 403].includes(error.response?.status ?? 0)) refresh()
      } finally {
        clearTimeout(timer)
        request.abort()
        if (!stopped) {
          // Three stream attempts, then at most four status-only polls before retrying SSE.
          failures = (failures + 1) % 7
          timer = setTimeout(connect, poll ? 15000 : 1000 * 2 ** failures)
        }
      }
    }
    void connect()
    return () => {
      stopped = true
      clearTimeout(timer)
      request.abort()
    }
  }, [client, wsId, category, q, accounts, providers, enabled])
}
