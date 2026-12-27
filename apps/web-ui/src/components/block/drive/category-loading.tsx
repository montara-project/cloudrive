import type { InfiniteData, UseInfiniteQueryResult } from '@tanstack/react-query'

import { Button, BusyLabel } from '@cloudrive/shared/ui'
import { useEffect, useState } from 'react'

import type { CategoryPage } from '@/lib/api/services/types/s3'

import { categoryStep } from './category-step'

type Props = {
  query: UseInfiniteQueryResult<InfiniteData<CategoryPage>>
  count: number
  partial: boolean
  denied: boolean
  expired: boolean
  refresh: () => void
}

export function CategoryLoading({ query, count, partial, denied, expired, refresh }: Props) {
  const [loads, setLoads] = useState(0)
  const { fetchNextPage, hasNextPage, isError, fetchStatus } = query
  const pages = query.data?.pages ?? []
  const meta = pages.at(-1)?.metadata
  const step = categoryStep(meta, pages.length, count, hasNextPage, loads)
  const busy = fetchStatus !== 'idle'
  useEffect(() => {
    if (!step || busy || isError) return
    const timer = setTimeout(() => {
      setLoads((n) => n + 1)
      void fetchNextPage({ cancelRefetch: false })
    }, 400)
    return () => clearTimeout(timer)
  }, [step, busy, isError, fetchNextPage, loads])

  if (denied) return <p>Access denied. Check your workspace permissions.</p>
  if (fetchStatus === 'paused') return <p>Offline. Reconnect to resume loading.</p>
  if (busy) return <BusyLabel>Loading files…</BusyLabel>
  if (isError)
    return (
      <>
        {expired
          ? 'Results expired. Refresh to continue.'
          : 'Could not load files. Check your connection and try again.'}
        <Button
          variant="outline"
          onClick={
            query.isFetchNextPageError && !expired
              ? () => void fetchNextPage({ cancelRefetch: false })
              : refresh
          }
        >
          {expired ? 'Refresh' : 'Retry'}
        </Button>
      </>
    )
  return (
    <>
      {step === 'next' ? (
        <BusyLabel>Loading more files…</BusyLabel>
      ) : (
        hasNextPage && (
          <Button variant="outline" onClick={() => void fetchNextPage({ cancelRefetch: false })}>
            {meta?.retryable ? 'Retry loading files' : 'Load more'}
          </Button>
        )
      )}
      {!step &&
        (pages.length > 3 || meta?.indexing || (!hasNextPage && (meta?.retryable || partial))) && (
          <Button variant="outline" onClick={() => void query.refetch({ cancelRefetch: false })}>
            Refresh
          </Button>
        )}
      {!count && !hasNextPage && !meta?.indexing && (
        <p>
          {partial || meta?.retryable
            ? 'No files available from responding accounts.'
            : 'No matching files.'}
        </p>
      )}
    </>
  )
}
