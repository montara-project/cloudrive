import { BusyLabel, Button, LoadingRows } from '@cloudrive/shared/ui'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import { isRestoring, transferQueries, useRefreshFolders } from '@/lib/api/queries/transfer-center'

import { JobCard } from './job-card'
import { Choice, Problem } from './parts'

const views = [
  { value: 'all', label: 'All transfers' },
  { value: 'active', label: 'Active' },
  { value: 'review', label: 'Needs review' },
  { value: 'finished', label: 'History' },
]

/** Stays mounted while the files view is open, so finished jobs refresh those folders too. */
export function useFinishedRefresh(wsId: string) {
  const jobs = useInfiniteQuery(transferQueries.jobs(wsId, ''))
  const refresh = useRefreshFolders(wsId)
  const seen = useRef<string>(undefined)
  const finished = jobs.data?.pages
    .flatMap((page) =>
      page.jobs
        .filter((job) => job.finished_at)
        .map((job) => `${job.id}:${job.undo?.finished_at ?? ''}`)
    )
    .join()
  useEffect(() => {
    if (finished === undefined || finished === seen.current) return
    if (seen.current !== undefined) refresh()
    seen.current = finished
  })
  return jobs.data?.pages[0]?.jobs.filter((job) => !job.finished_at || isRestoring(job)).length ?? 0
}

export function Queue({ wsId, review }: { wsId: string; review: (id: string) => void }) {
  const [view, setView] = useState('all')
  const list = useInfiniteQuery(transferQueries.jobs(wsId, view === 'all' ? '' : view))
  const jobs = list.data?.pages.flatMap((page) => page.jobs) ?? []
  return (
    <section aria-label="Transfer Center" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 flex-1 basis-56 text-sm text-muted-foreground">
          Transfers run on the server. You can close this page.
        </p>
        <Choice label="Show transfers" value={view} options={views} onChange={setView} />
      </div>
      {list.isPending ? (
        <LoadingRows label="Loading transfers…" />
      ) : !list.data ? (
        <Problem error={list.error} retry={() => void list.refetch()} />
      ) : (
        <>
          {list.isError && <Problem error={list.error} retry={() => void list.refetch()} />}
          {jobs.length ? (
            <ul className="space-y-3">
              {jobs.map((job) => (
                <JobCard key={job.id} wsId={wsId} job={job} review={() => review(job.id)} />
              ))}
            </ul>
          ) : (
            <p className="rounded-xl border p-6 text-center text-sm text-muted-foreground">
              {view === 'all'
                ? 'No transfers yet. Select files in Browse to start one.'
                : 'No transfers in this list.'}
            </p>
          )}
          {list.hasNextPage && (
            <Button
              variant="outline"
              className="w-full"
              disabled={list.isFetchingNextPage}
              onClick={() => void list.fetchNextPage()}
            >
              {list.isFetchingNextPage ? <BusyLabel>Loading…</BusyLabel> : 'Show older'}
            </Button>
          )}
        </>
      )}
    </section>
  )
}
