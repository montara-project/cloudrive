import { Button, Input, LoadingRows } from '@cloudrive/shared/ui'
import { IconFolders, IconSearch, IconTransfer } from '@tabler/icons-react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'

import type { TransferJob } from '@/lib/api/dtos/transfer-center'

import { PageEmpty } from '@/components/block/common/page-status'
import { isRestoring, transferQueries, useRefreshFolders } from '@/lib/api/queries/transfer-center'

import { listHeader, primaryButton, SharedEmpty } from '../../drive/shared-controls'
import { columns, JobCard } from './job-card'
import { Choice, Pager, Problem, usePages } from './parts'

const views = [
  { value: 'all', label: 'All statuses' },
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
  return {
    active: jobs.data?.jobs.filter(isOpen).length ?? 0,
    empty: jobs.isSuccess && !jobs.data.jobs.length,
  }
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

export function QueueTools({
  view,
  show,
  text,
  change,
}: {
  view: string
  show: (s: string) => void
  text: string
  change: (s: string) => void
}) {
  return (
    <div className="flex min-w-0 flex-1 items-center justify-end gap-2 max-sm:basis-full">
      <div className="relative min-w-0 flex-1 sm:max-w-72">
        <IconSearch className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground pointer-events-none" />
        <Input
          type="search"
          aria-label="Search transfers"
          placeholder="Search transfers"
          value={text}
          onChange={(e) => change(e.target.value)}
          className="h-10 rounded-xl border-border ps-10 shadow-none"
        />
      </div>
      <Choice
        label="Show transfers"
        value={view}
        options={views}
        onChange={show}
        className="h-10 w-auto shrink-0 gap-2 rounded-xl border-border text-sm font-bold shadow-none"
      />
    </div>
  )
}
export function Queue({
  wsId,
  view,
  query,
  review,
  browse,
  clear,
}: {
  wsId: string
  view: string
  query: string
  review: (id: string) => void
  browse: () => void
  /** Resets the search and the status filter. */
  clear: () => void
}) {
  const top = useRef<HTMLDivElement>(null)
  const pages = usePages()
  const list = useQuery({
    ...transferQueries.jobs(wsId, view === 'all' ? '' : view, pages.cursor, query),
    placeholderData: keepPreviousData,
  })
  const jobs = list.data?.jobs ?? []
  const running = jobs.filter((j) => j.status === 'running')
  const recent = jobs.filter((j) => j.status !== 'running')
  useOlderRefresh(wsId, jobs, !!pages.cursor || !!query || view !== 'all')
  return (
    <section aria-label="Transfer Center" className="@container space-y-2">
      <div ref={top} className="scroll-mt-16" />
      {list.isPending ? (
        <LoadingRows label="Loading transfers…" />
      ) : (
        <>
          {list.isError && <Problem error={list.error} retry={() => void list.refetch()} />}
          {jobs.length > 0 ? (
            <>
              {!!running.length && (
                <ul className="space-y-3">
                  {running.map((job) => (
                    <JobCard key={job.id} wsId={wsId} job={job} review={() => review(job.id)} />
                  ))}
                </ul>
              )}
              {!!recent.length && (
                <>
                  <h2 className="py-3 text-xl font-extrabold">
                    Recent transfers{' '}
                    <span className="text-base text-muted-foreground">{recent.length}</span>
                  </h2>
                  <div className="rounded-2xl border bg-background text-sm">
                    <div
                      aria-hidden
                      className={`${listHeader} ${columns} rounded-t-2xl @max-4xl:hidden`}
                    >
                      <span>Transfer</span>
                      <span>From and to</span>
                      <span>Size</span>
                      <span>Status</span>
                      <span>Started</span>
                      <span className="text-end">Actions</span>
                    </div>
                    <ul
                      aria-busy={list.isPlaceholderData}
                      className="divide-y aria-busy:opacity-60 [&>li:last-child>div]:rounded-b-2xl"
                    >
                      {recent.map((job) => (
                        <JobCard key={job.id} wsId={wsId} job={job} review={() => review(job.id)} />
                      ))}
                    </ul>
                  </div>
                </>
              )}
            </>
          ) : (
            list.data &&
            (pages.page > 1 ? (
              <PageEmpty icon={IconTransfer} message="No transfers on this page." size="section" />
            ) : query || view !== 'all' ? (
              <SharedEmpty
                icon={IconSearch}
                title="No matching transfers"
                description="Try another name or status."
              >
                <Button
                  variant="outline"
                  className="h-10 rounded-full border-border px-5 font-bold shadow-none max-md:h-11"
                  onClick={clear}
                >
                  Clear filters
                </Button>
              </SharedEmpty>
            ) : (
              <SharedEmpty
                icon={IconTransfer}
                title="No transfers yet"
                description="Select files or folders in Browse, then copy or move them to another account. You can follow the progress here."
              >
                <Button className={primaryButton} onClick={browse}>
                  <IconFolders />
                  Browse files
                </Button>
              </SharedEmpty>
            ))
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
