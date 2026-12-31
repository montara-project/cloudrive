import type { PoolUpload } from '@/lib/api/models/pools'
import type { PoolUploadApi } from '@/lib/api/services/pools'

import { transfer, uploadError } from './pool-transfer'

export type PoolTarget = { wsId: string; poolId: string; folder?: string; place: string }
export type PoolJob = PoolTarget & {
  id: string
  file: File
  /** Idempotency key: kept while the server session may still be open. */
  key: string
  controller: AbortController
  state: 'queued' | 'active' | 'canceling' | 'interrupted' | PoolUpload['state']
  upload?: PoolUpload
  reason?: string
  status?: number
}

export const isPending = (job: PoolJob) => ['queued', 'active', 'canceling'].includes(job.state)
const isFinal = (job: PoolJob) => !!job.upload && job.upload.state !== 'uploading'

// The file may exist in Google after these, so sending it again could duplicate it.
export const canRetryJob = (job: PoolJob) =>
  job.state === 'canceled' ||
  (job.state === 'failed' && !['verification_failed', 'unconfirmed'].includes(job.reason ?? ''))

/** Jobs a user may see: only this workspace's, and none once access is gone. */
export const visibleJobs = (jobs: PoolJob[], wsId: string, allowed: boolean) =>
  allowed ? jobs.filter((job) => job.wsId === wsId) : []

const NOTIFY_MS = 150

/** A few files at a time, each with the destination chosen when it was added. */
export class PoolQueue {
  private jobs: PoolJob[] = []
  private tail = Promise.resolve()
  private workers = 0
  private timer?: ReturnType<typeof setTimeout>
  private api: (target: PoolTarget) => PoolUploadApi
  private notify: (jobs: PoolJob[]) => void
  private settled: (job: PoolJob) => void
  private wait?: Parameters<typeof transfer>[1]['wait']
  private limit: number

  constructor(
    api: (target: PoolTarget) => PoolUploadApi,
    notify: (jobs: PoolJob[]) => void,
    settled: (job: PoolJob) => void,
    wait?: Parameters<typeof transfer>[1]['wait'],
    limit = 3
  ) {
    this.api = api
    this.notify = notify
    this.settled = settled
    this.wait = wait
    this.limit = limit
  }

  private update() {
    clearTimeout(this.timer)
    this.timer = undefined
    this.notify(this.jobs.map((job) => ({ ...job })))
  }

  add(files: File[], target: PoolTarget) {
    for (const file of files) {
      const job: PoolJob = {
        ...target,
        id: crypto.randomUUID(),
        key: crypto.randomUUID(),
        file,
        controller: new AbortController(),
        state: 'queued',
      }
      this.jobs.push(job)
    }
    this.update()
    return this.start()
  }

  /** Fills the free worker slots. Resolves once every worker has run out of jobs. */
  private start() {
    const started = [this.tail]
    while (this.workers < this.limit) started.push(this.work())
    this.tail = Promise.all(started).then(() => {})
    return this.tail
  }

  private async work() {
    this.workers++
    // Lets the caller cancel a job it just added before anything is sent.
    await Promise.resolve()
    // `run` marks the job active before it waits, so no other worker can pick it.
    for (;;) {
      const job = this.jobs.find((j) => j.state === 'queued')
      if (!job) break
      await this.run(job)
    }
    this.workers--
  }

  private settle(job: PoolJob) {
    if (!this.jobs.some((j) => j.poolId === job.poolId && isPending(j))) this.settled(job)
  }

  private async run(job: PoolJob) {
    if (job.state === 'queued') job.state = 'active'
    this.update()
    const { signal } = job.controller
    try {
      const upload = await transfer(this.api(job), {
        file: job.file,
        key: job.key,
        upload: job.upload,
        folder: job.folder,
        signal,
        wait: this.wait,
        onUpdate: (upload) => {
          job.upload = upload
          this.timer ??= setTimeout(() => this.update(), NOTIFY_MS)
        },
      })
      job.state = upload.state
      job.reason = upload.reason
    } catch (error) {
      const { code, status } = uploadError(error)
      job.reason = code
      job.status = status
      // Without a session nothing was sent. With one, the user can resume it.
      job.state = job.upload ? 'interrupted' : signal.aborted ? 'canceled' : 'failed'
    }
    this.update()
    this.settle(job)
  }

  resume(id: string) {
    return this.retry((job) => job.id === id)
  }

  /** Skips files that may already be in Google, like `canRetryJob`. */
  retryFailed(wsId: string) {
    return this.retry((job) => job.wsId === wsId)
  }

  private retry(match: (job: PoolJob) => boolean) {
    for (const job of this.jobs) {
      if (!match(job) || !(job.state === 'interrupted' || canRetryJob(job))) continue
      if (isFinal(job)) {
        job.key = crypto.randomUUID()
        job.upload = undefined
      }
      job.controller = new AbortController()
      job.state = 'queued'
      job.reason = undefined
      job.status = undefined
    }
    this.update()
    return this.start()
  }

  cancel(id?: string) {
    this.stop((job) => !id || job.id === id)
  }

  cancelAll(wsId: string) {
    this.stop((job) => job.wsId === wsId)
  }

  private stop(match: (job: PoolJob) => boolean) {
    // One dropped job per pool: these never run, so nothing else would settle them.
    const dropped = new Map<string, PoolJob>()
    for (const job of this.jobs) {
      if (!match(job)) continue
      if (job.state === 'queued' && !job.upload) {
        job.state = 'canceled'
        dropped.set(job.poolId, job)
      } else if (job.state === 'active') {
        job.state = 'canceling'
        job.controller.abort()
      } else if (job.state === 'interrupted' || job.state === 'queued') {
        // An open server session still reserves space, so close it there too.
        job.state = 'canceling'
        job.controller.abort()
        void this.run(job)
      }
    }
    this.update()
    for (const job of dropped.values()) this.settle(job)
  }

  clear(wsId: string) {
    this.jobs = this.jobs.filter(
      (job) => job.wsId !== wsId || isPending(job) || job.state === 'interrupted'
    )
    this.update()
  }
}
