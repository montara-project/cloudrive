import { useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { useEffect } from 'react'

import { invalidate704, queries704 } from '@/lib/api/queries/tools704'

// Keep the IP budget cooldown across workspace switches and remounts.
const minInterval = 4000
let nextPoll = 0

export function useChanges704(ws: string, ids: string[]) {
  const client = useQueryClient()
  const key = JSON.stringify([...new Set(ids)].sort())
  useEffect(() => {
    const accounts = JSON.parse(key) as string[]
    if (!ws || !accounts.length) return
    const interval = Math.max(minInterval, Math.ceil(60000 / accounts.length))
    let offset = 0,
      stopped = false,
      running = false
    const poll = async () => {
      if (stopped || running || document.hidden || !navigator.onLine || Date.now() < nextPoll)
        return
      running = true
      nextPoll = Date.now() + minInterval
      const query = queries704(ws, accounts[offset]!).changes()
      offset = (offset + 1) % accounts.length
      const previous = client.getQueryData(query.queryKey)
      try {
        const next = await client.fetchQuery(query)
        if (!stopped && previous && next.generation && previous.generation !== next.generation)
          invalidate704(client, ws)
      } catch (error) {
        // Fiber sends Retry-After in seconds. Skip disconnected accounts.
        if (isAxiosError(error) && error.response?.status === 429) {
          const seconds = Number(error.response.headers['retry-after'])
          const delay = Number.isFinite(seconds) && seconds > 0 ? seconds : 60
          nextPoll = Math.max(nextPoll, Date.now() + delay * 1000)
        }
      } finally {
        running = false
      }
    }
    const resume = () => void poll()
    resume()
    const timer = window.setInterval(resume, interval)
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
