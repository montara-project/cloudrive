import type { InfiniteData, QueryClient, QueryKey } from '@tanstack/react-query'

import type { CategoryPage, CategoryStatus } from '../services/types/s3'

type Listing = InfiniteData<CategoryPage>

// One timer per filter set. Coalesce nearby account completions and keep a
// trailing refresh for file changes even when the next event is a heartbeat.
export function categoryRefresh(client: QueryClient, queryKey: QueryKey) {
  const state = () => client.getQueryState<Listing>(queryKey)
  let previous = state()?.data?.pages.at(-1)?.metadata
  let nextCounts = Date.now() + 60000
  let nextCompletion = 0
  let due = Infinity
  let timer: ReturnType<typeof setTimeout>
  let latest: CategoryStatus

  function publish(status: CategoryStatus) {
    client.setQueryData<Listing>(queryKey, (old) => {
      const page = old?.pages.at(-1)
      if (!old || !page?.metadata.indexing) return old
      return {
        ...old,
        pages: [...old.pages.slice(0, -1), { ...page, metadata: { ...page.metadata, ...status } }],
      }
    })
  }

  function refresh() {
    due = Infinity
    const query = state()
    if (!query?.data || query.status === 'error') return
    if (query.fetchStatus !== 'idle') {
      // A next-page request must finish before replaying its cursor chain.
      schedule(Date.now() + 1000)
      return
    }
    if (query.data.pages.length > 3) {
      publish(latest)
      return
    }
    nextCounts = Date.now() + 60000
    nextCompletion = Date.now() + 5000
    void client.refetchQueries({ queryKey, exact: true }, { cancelRefetch: false })
  }

  function schedule(at: number) {
    if (at >= due) return
    clearTimeout(timer)
    due = at
    timer = setTimeout(refresh, Math.max(0, at - Date.now()))
  }

  function update(status: CategoryStatus) {
    const query = state()
    if (!query?.data || query.status === 'error') return
    // Losing a source invalidates every cursor, including long listings that
    // normally skip automatic replay. Clear stale rows before reloading.
    if (previous?.sources?.length) {
      const key = (s: NonNullable<CategoryStatus['sources']>[number]) =>
        JSON.stringify([s.account_id, s.source, s.drive_id])
      const visible = new Set(status.sources?.filter((s) => s.failure !== 'denied').map(key))
      if (previous.sources.some((s) => s.failure !== 'denied' && !visible.has(key(s)))) {
        clearTimeout(timer)
        void client.resetQueries({ queryKey, exact: true })
        return
      }
    }
    latest = status
    const finished = status.indexed_accounts > (previous?.indexed_accounts ?? 0)
    const counts = new Map(previous?.indexing_accounts?.map((a) => [a.account_id, a.files]))
    const changed = status.indexing_accounts.some((a) => counts.get(a.account_id) !== a.files)
    previous = status
    if (status.indexing) publish(status)
    if (!status.indexing || finished) {
      schedule(Math.max(Date.now() + 400, status.indexing ? nextCompletion : 0))
    } else if (changed && query.data.pages.length <= 3) {
      schedule(nextCounts)
    }
  }

  return { update, cancel: () => clearTimeout(timer) }
}
