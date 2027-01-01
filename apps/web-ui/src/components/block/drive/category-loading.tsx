import type { InfiniteData, UseInfiniteQueryResult } from '@tanstack/react-query'

import { Button, BusyLabel } from '@cloudrive/shared/ui'
import {
  IconChevronDown,
  IconZoomCancel,
  IconRestore,
  IconPhoto,
  IconFiles,
} from '@tabler/icons-react'
import { useEffect, useState } from 'react'

import type { CategoryPage } from '@/lib/api/services/types/s3'

import { PageEmpty } from '@/components/block/common/page-status'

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
          <Button
            className="h-[34px] rounded-lg font-bold shadow-none"
            variant="outline"
            onClick={() => void fetchNextPage({ cancelRefetch: false })}
          >
            {meta?.retryable ? 'Retry loading files' : 'Load more'}
            <IconChevronDown />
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
        <div className="order-first w-full">
          <PageEmpty
            message={
              partial || meta?.retryable
                ? 'No files available from responding accounts.'
                : 'No matching files.'
            }
            size="section"
          />
        </div>
      )}
    </>
  )
}

export function NoMatches({
  title,
  docs,
  description,
  account,
  term,
  clearFilters,
  switchSection,
}: {
  title: string
  docs: boolean
  description: string
  account?: string
  term: string
  clearFilters?: () => void
  switchSection: () => void
}) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 py-8 text-center lg:pb-[13vh]">
      <div className="grid size-[72px] place-items-center rounded-3xl bg-primary/10 text-primary">
        <IconZoomCancel className="size-8" />
      </div>
      <h2 role="status" className="text-2xl font-black tracking-tight">
        No matches in {title}
      </h2>
      <p className="max-w-full text-base wrap-anywhere text-muted-foreground">
        No {description}
        {account ? ' in ' + account : ''}
        {term ? ' match “' + term + '”' : ' found'}.
      </p>
      <div className="mt-2 flex flex-wrap justify-center gap-2.5 [&_button]:h-10 [&_button]:rounded-full [&_button]:px-5 [&_button]:font-extrabold max-md:[&_button]:h-11">
        {clearFilters && (
          <Button className="bg-[#0078d4] text-white hover:bg-[#0069bf]" onClick={clearFilters}>
            <IconRestore />
            Clear search and filters
          </Button>
        )}
        <Button variant="outline" className="border-border shadow-none" onClick={switchSection}>
          {docs ? <IconPhoto /> : <IconFiles />}
          {term ? 'Search in ' : 'Browse '}
          {docs ? 'Gallery' : 'Documents'}
        </Button>
      </div>
    </div>
  )
}
