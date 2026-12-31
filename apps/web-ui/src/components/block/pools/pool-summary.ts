import { isPending, type PoolJob } from './pool-queue'

export const isIssue = (job: PoolJob) => job.state === 'failed' || job.state === 'interrupted'

/** Overall progress. Canceled files are left out, so the rest can still reach 100%. */
export function summarize(jobs: PoolJob[]) {
  // `left` is what the queue will still send, so paused and failed files are not in it.
  const sum = { sent: 0, total: 0, left: 0, percent: 0, active: 0, waiting: 0, failed: 0, done: 0 }
  for (const job of jobs) {
    if (job.state === 'canceled') continue
    sum.total += job.file.size
    if (job.state === 'completed') sum.sent += job.file.size
    else if (job.state !== 'failed') sum.sent += job.upload?.offset ?? 0
    if (job.state === 'queued' || job.state === 'active')
      sum.left += job.file.size - (job.upload?.offset ?? 0)
    if (job.state === 'completed') sum.done++
    else if (job.state === 'queued') sum.waiting++
    else if (isPending(job)) sum.active++
    else sum.failed++
  }
  if (sum.total) sum.percent = Math.floor((100 * sum.sent) / sum.total)
  else if (sum.done && !sum.active && !sum.waiting && !sum.failed) sum.percent = 100
  return sum
}

/** The rows worth showing in a long list, in queue order: at most 46. */
export function compactJobs(jobs: PoolJob[]) {
  const shown = new Set([
    ...jobs.filter((job) => job.state === 'active' || job.state === 'canceling').slice(0, 20),
    ...jobs.filter(isIssue).slice(0, 20),
    ...jobs.filter((job) => job.state === 'queued').slice(0, 3),
    ...jobs.filter((job) => job.state === 'completed' || job.state === 'canceled').slice(-3),
  ])
  return jobs.filter((job) => shown.has(job))
}
