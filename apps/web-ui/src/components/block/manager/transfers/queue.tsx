import { Button, LoadingRows } from '@cloudrive/shared/ui'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import type { TransferJob } from '@/lib/api/dtos/transfer-center'

import { isRestoring, transferQueries, useRefreshFolders } from '@/lib/api/queries/transfer-center'

import { columns, JobCard } from './job-card'
import { Choice, Pager, Problem, usePages } from './parts'

const views = [
  { value: 'all', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'review', label: 'Needs review' },
  { value: 'completed', label: 'Completed' },
  { value: 'completed_with_errors', label: 'With errors' },
  { value: 'failed', label: 'Failed' },
  { value: 'canceled', label: 'Canceled' },
]

const isOpen = (job: TransferJob) => !job.finished_at || isRestoring(job)

/** Stays mounted while the files view is open, so finished jobs refresh those folders too. */
export function useFinishedRefresh(wsId: string) {
  const jobs = useQuery(transferQueries.jobs(wsId, '', ''))
  const refresh = useRefreshFolders(wsId)
  const seen = useRef<string>(undefined)
  const finished = jobs.data?.jobs
    .filter((job) => job.finished_at)
    .map((job) => `${job.id}:${job.undo?.finished_at ?? ''}`)
    .join()
  useEffect(() => {
    if (finished === undefined || finished === seen.current) return
    if (seen.current !== undefined) refresh()
    seen.current = finished
  })
  return jobs.data?.jobs.filter(isOpen).length ?? 0
}

/** The hook above only watches the newest page. A restore can also end on an older one. */
function useOlderRefresh(wsId: string, jobs: TransferJob[], older: boolean) {
  const refresh = useRefreshFolders(wsId)
  const open = useRef(new Set<string>())
  useEffect(() => {
    const ended = jobs.some((job) => !isOpen(job) && open.current.has(job.id))
    open.current = new Set(jobs.filter(isOpen).map((job) => job.id))
    if (ended && older) refresh()
  })
}

export function Queue({ wsId, review }: { wsId: string; review: (id: string) => void }) {
  const [view, setView] = useState('all')
  const top = useRef<HTMLDivElement>(null)
  const pages = usePages()
  const list = useQuery({
    ...transferQueries.jobs(wsId, view === 'all' ? '' : view, pages.cursor),
    placeholderData: keepPreviousData,
  })
  const jobs = list.data?.jobs ?? []
  useOlderRefresh(wsId, jobs, !!pages.cursor)
  const show = (value: string) => {
    setView(value)
    pages.reset()
  }
  return (
    <section
      aria-label="Transfer Center"
      className="@container space-y-3 max-sm:[&_button]:min-h-11"
    >
      <div ref={top} className="scroll-mt-20 space-y-2">
        <p className="text-sm text-muted-foreground">
          Transfers run on the server. You can close this page.
        </p>
        <div className="@2xl:hidden">
          <Choice
            label="Show transfers"
            value={view}
            options={views}
            onChange={show}
            className="w-full"
          />
        </div>
        <div role="group" aria-label="Show transfers" className="flex gap-1 @max-2xl:hidden">
          {views.map(({ value, label }) => (
            <Button
              key={value}
              size="sm"
              variant={view === value ? 'secondary' : 'ghost'}
              aria-pressed={view === value}
              onClick={() => show(value)}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>
      {list.isPending ? (
        <LoadingRows label="Loading transfers…" />
      ) : (
        <>
          {list.isError && <Problem error={list.error} retry={() => void list.refetch()} />}
          {jobs.length > 0 ? (
            <div className="rounded-xl border bg-card text-sm">
              <div
                aria-hidden
                className={`${columns} border-b py-2 text-xs font-medium text-muted-foreground @max-4xl:hidden`}
              >
                <span>Transfer</span>
                <span>Status</span>
                <span>Size</span>
                <span>Time</span>
              </div>
              <ul aria-busy={list.isPlaceholderData} className="divide-y aria-busy:opacity-60">
                {jobs.map((job) => (
                  <JobCard key={job.id} wsId={wsId} job={job} review={() => review(job.id)} />
                ))}
              </ul>
            </div>
          ) : (
            list.data && (
              <p className="rounded-xl border p-6 text-center text-sm text-muted-foreground">
                {pages.page > 1
                  ? 'No transfers on this page.'
                  : view === 'all'
                    ? 'No transfers yet. Select files in Browse to start one.'
                    : 'No transfers in this list.'}
              </p>
            )
          )}
        </>
      )}
      <Pager
        label="Transfer pages"
        top={top}
        pages={pages}
        next={list.data?.next}
        loading={list.isPlaceholderData}
      />
    </section>
  )
}
