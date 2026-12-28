import { useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'

import { invalidate704, queries704 } from '@/lib/api/queries/tools704'

// Rotate through large workspaces without opening a timer per account.
// The provider cursor stays on the API server. React Query deduplicates tabs
// mounted within this client and keeps generations separate from file data.
export function useChanges704(ws: string, ids: string[]) {
  const client = useQueryClient()
  const key = JSON.stringify(ids)
  useEffect(() => {
    const accounts = JSON.parse(key) as string[]
    if (!ws || !accounts.length) return
    let offset = 0,
      stopped = false,
      running = false
    const poll = async () => {
      if (stopped || running || document.hidden || !navigator.onLine) return
      running = true
      let changed = false
      const batch = accounts.slice(offset, offset + 5)
      offset = (offset + batch.length) % accounts.length
      await Promise.all(
        batch.map(async (account) => {
          const query = queries704(ws, account).changes()
          const previous = client.getQueryData(query.queryKey)
          try {
            const next = await client.fetchQuery(query)
            if (previous && next.generation && previous.generation !== next.generation)
              changed = true
          } catch {
            // A disconnected account must not stop the rest of the workspace.
          }
        })
      )
      if (!stopped && changed) invalidate704(client, ws)
      running = false
    }
    const resume = () => void poll()
    resume()
    const timer = window.setInterval(resume, accounts.length <= 5 ? 60000 : 15000)
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('online', resume)
    return () => {
      stopped = true
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('online', resume)
    }
  }, [client, key, ws])
}
