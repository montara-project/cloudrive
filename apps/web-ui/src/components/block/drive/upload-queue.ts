import { uploadFailure } from '@cloudrive/shared/lib'
import { isAxiosError } from 'axios'

import type { DriveAction } from '@/lib/api/services/types/s3'

import { SpeedMeter, paceLabel } from '../pools/pool-rate'

export type Destination = {
  id: string
  name: string
  brand?: string
  slug?: string
  provider?: string
  /** Set for queues that outlive a workspace switch, so each one shows only its own files. */
  workspace?: string
  maxUpload?: number
}
export type Send = (request: Extract<DriveAction, { action: 'upload' }>) => Promise<void>

export type Job = {
  /** Kept over retries, so a destination can recognize a file whose reply was lost. */
  id: string
  file: File
  target: Destination
  key: string
  controller: AbortController
  sent: number
  pace?: string
  state:
    | 'queued'
    | 'sending'
    | 'accepted'
    | 'conflict'
    | 'failed'
    | 'canceled'
    | 'oversize'
    | 'skipped'
  canReplace?: boolean
  reason?: string
}

export function pending(job: Job) {
  return job.state === 'queued' || job.state === 'sending'
}

// Keep the destination captured at selection time even if the user navigates
// to another folder. Serial transfers bound memory and provider concurrency.
export class UploadQueue {
  private jobs: Job[] = []
  private tail = Promise.resolve()
  private notify: (jobs: Job[]) => void
  private describe: (error: unknown) => string
  private resumable: boolean
  constructor(notify: (jobs: Job[]) => void, describe = uploadFailure, resumable = false) {
    this.resumable = resumable
    this.notify = notify
    this.describe = describe
  }

  private update() {
    this.notify(this.jobs.map((job) => ({ ...job })))
  }

  // One refresh per selection, including when the last file fails.
  private refresh = new Map<string, Promise<void>>()
  afterBatch(account: string, invalidate: () => void | Promise<unknown>) {
    const batch = this.tail
    if (this.refresh.get(account) === batch) return
    this.refresh.set(account, batch)
    void batch
      .then(() => {
        if (this.refresh.get(account) === batch) {
          this.refresh.delete(account)
          return invalidate()
        }
      })
      .catch(() => {})
  }

  add(files: File[], target: Destination, prefix: string, send: Send) {
    for (const file of files) {
      const job: Job = {
        id: crypto.randomUUID(),
        file,
        target: { ...target },
        key: prefix + file.name,
        controller: new AbortController(),
        sent: 0,
        state:
          file.size > (target.maxUpload ?? (this.resumable ? Infinity : 64 * 1024 * 1024))
            ? 'oversize'
            : 'queued',
      }
      this.jobs.push(job)
      if (pending(job)) this.enqueue(job, send)
    }
    this.update()
    return this.tail
  }

  keepBoth(controller: AbortController, send: Send) {
    return this.resume(controller, send, 'copy')
  }

  skip(controller: AbortController) {
    const job = this.jobs.find((j) => j.controller === controller)
    if (job?.state !== 'conflict') return
    job.state = 'skipped'
    this.update()
  }

  resume(controller: AbortController, send: Send, choice: 'retry' | 'copy' | 'replace' = 'retry') {
    const job = this.jobs.find((j) => j.controller === controller)
    if (!job) return
    if (choice === 'retry' ? !['failed', 'canceled'].includes(job.state) : job.state !== 'conflict')
      return
    if (choice === 'replace' && !job.canReplace) return
    if (job.state === 'canceled' && (this.resumable || job.target.maxUpload))
      job.id = crypto.randomUUID()
    job.pace = undefined
    job.canReplace = false
    job.controller = new AbortController()
    job.state = 'queued'
    job.reason = undefined
    job.sent = 0
    this.update()
    this.enqueue(job, send, choice)
    return this.tail
  }

  private enqueue(job: Job, send: Send, choice: 'retry' | 'copy' | 'replace' = 'retry') {
    const controller = job.controller
    this.tail = this.tail.then(() => {
      if (!controller.signal.aborted) return this.transfer(job, send, choice)
    })
  }

  private async transfer(job: Job, send: Send, choice: 'retry' | 'copy' | 'replace' = 'retry') {
    const {
      file,
      key,
      target,
      controller: { signal },
    } = job
    if (signal.aborted || job.state !== 'queued') return
    const meter = this.resumable || target.maxUpload ? new SpeedMeter() : undefined
    let last: number | undefined
    job.state = 'sending'
    this.update()
    try {
      await send({
        action: 'upload',
        uploadId: job.id,
        key,
        account: target.id,
        file,
        signal,
        keepBoth: choice === 'copy',
        replace: choice === 'replace',
        onSaved: (saved) => {
          job.key = saved
        },
        onProgress: (loaded) => {
          if (signal.aborted || job.state !== 'sending') return
          if (meter) {
            const now = Date.now()
            if (last === undefined || loaded < job.sent) meter.reset(now)
            else if (loaded > job.sent) meter.add(loaded - job.sent, now - last, now)
            last = now
            job.pace = paceLabel(meter.rate(now), file.size - loaded)
          }
          job.sent = loaded
          this.update()
        },
      })
      if (signal.aborted) return
      job.state = 'accepted'
      job.sent = file.size
    } catch (error) {
      if (signal.aborted) return
      const response = isAxiosError(error) ? error.response : undefined
      job.state =
        response?.status === 413 ? 'oversize' : response?.status === 409 ? 'conflict' : 'failed'
      job.canReplace = job.state === 'conflict' && response?.data?.canReplace === true
      job.reason = this.describe(error)
    }
    this.update()
  }

  cancel(controller?: AbortController) {
    for (const job of this.jobs) {
      if (pending(job) && (!controller || controller === job.controller)) {
        job.state = 'canceled'
        job.controller.abort()
      }
    }
    if (controller) this.update()
  }

  clear(workspace?: string) {
    this.jobs = this.jobs.filter((job) => pending(job) || job.target.workspace !== workspace)
    this.update()
  }
}
