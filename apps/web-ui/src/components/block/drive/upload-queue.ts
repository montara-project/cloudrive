import { isAxiosError } from 'axios'

import type { DriveAction } from '@/lib/api/services/types/s3'

export type Destination = { id: string; name: string }
type Send = (request: Extract<DriveAction, { action: 'upload' }>) => Promise<void>

export type Job = {
  file: File
  target: Destination
  key: string
  controller: AbortController
  sent: number
  state: 'queued' | 'sending' | 'accepted' | 'conflict' | 'failed' | 'canceled' | 'oversize'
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
  constructor(notify: (jobs: Job[]) => void) {
    this.notify = notify
  }

  private update() {
    this.notify(this.jobs.map((job) => ({ ...job })))
  }

  // One refresh per selection, including when the last file fails.
  private refresh = new Map<string, Promise<void>>()
  afterBatch(account: string, done: () => void | Promise<unknown>) {
    const batch = this.tail
    if (this.refresh.get(account) === batch) return
    this.refresh.set(account, batch)
    void batch
      .then(() => {
        if (this.refresh.get(account) === batch) {
          this.refresh.delete(account)
          return done()
        }
      })
      .catch(() => {})
  }

  add(files: File[], target: Destination, prefix: string, send: Send) {
    for (const file of files) {
      const job: Job = {
        file,
        target,
        key: prefix + file.name,
        controller: new AbortController(),
        sent: 0,
        state: file.size > 64 * 1024 * 1024 ? 'oversize' : 'queued',
      }
      this.jobs.push(job)
      if (pending(job)) this.tail = this.tail.then(() => this.transfer(job, send))
    }
    this.update()
    return this.tail
  }

  keepBoth(controller: AbortController, send: Send) {
    const job = this.jobs.find((item) => item.controller === controller)
    if (!job || job.state !== 'conflict') return
    job.state = 'queued'
    job.sent = 0
    this.update()
    this.tail = this.tail.then(() => this.transfer(job, send, true))
    return this.tail
  }

  private async transfer(job: Job, send: Send, keepBoth = false) {
    const {
      file,
      key,
      target,
      controller: { signal },
    } = job
    if (signal.aborted) return
    job.state = 'sending'
    this.update()
    try {
      await send({
        action: 'upload',
        key,
        account: target.id,
        file,
        signal,
        keepBoth,
        onSaved: (saved) => {
          job.key = saved
        },
        onProgress: (loaded) => {
          if (job.state !== 'sending') return
          job.sent = loaded
          this.update()
        },
      })
      job.state = 'accepted'
      job.sent = file.size
    } catch (error) {
      if (signal.aborted) return
      const response = isAxiosError(error) ? error.response : undefined
      job.state =
        response?.status === 413
          ? 'oversize'
          : response?.status === 409 && !keepBoth
            ? 'conflict'
            : 'failed'
      job.reason =
        response?.data?.message || (error instanceof Error ? error.message : 'Upload failed')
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

  clear() {
    this.jobs = this.jobs.filter(pending)
    this.update()
  }
}
