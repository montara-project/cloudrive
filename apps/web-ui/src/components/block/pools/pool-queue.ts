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

/** One file at a time, each with the destination chosen when it was added. */
export class PoolQueue {
  private jobs: PoolJob[] = []
  private tail = Promise.resolve()
  private api: (target: PoolTarget) => PoolUploadApi
  private notify: (jobs: PoolJob[]) => void
  private settled: (job: PoolJob) => void
  private wait?: Parameters<typeof transfer>[1]['wait']

  constructor(
    api: (target: PoolTarget) => PoolUploadApi,
    notify: (jobs: PoolJob[]) => void,
    settled: (job: PoolJob) => void,
    wait?: Parameters<typeof transfer>[1]['wait']
  ) {
    this.api = api
    this.notify = notify
    this.settled = settled
    this.wait = wait
  }

  private update() {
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
      this.enqueue(job)
    }
    this.update()
    return this.tail
  }

  private enqueue(job: PoolJob) {
    this.tail = this.tail.then(() => (job.state === 'queued' ? this.run(job) : undefined))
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
          this.update()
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
    if (!this.jobs.some((j) => j.poolId === job.poolId && isPending(j))) this.settled(job)
  }

  resume(id: string) {
    const job = this.jobs.find((j) => j.id === id)
    if (!job || !(job.state === 'interrupted' || canRetryJob(job))) return
    if (isFinal(job)) {
      job.key = crypto.randomUUID()
      job.upload = undefined
    }
    job.controller = new AbortController()
    job.state = 'queued'
    job.reason = undefined
    job.status = undefined
    this.enqueue(job)
    this.update()
    return this.tail
  }

  cancel(id?: string) {
    for (const job of this.jobs) {
      if (id && job.id !== id) continue
      if (job.state === 'queued' && !job.upload) job.state = 'canceled'
      else if (job.state === 'active') {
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
  }

  clear(wsId: string) {
    this.jobs = this.jobs.filter(
      (job) => job.wsId !== wsId || isPending(job) || job.state === 'interrupted'
    )
    this.update()
  }
}
