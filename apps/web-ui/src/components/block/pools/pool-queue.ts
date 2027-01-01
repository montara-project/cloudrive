import type { PoolUpload } from '@/lib/api/models/pools'
import type { PoolUploadApi } from '@/lib/api/services/pools'

import type { PendingUpload } from './pool-queue-storage'

import { ChunkSizer } from './pool-chunk'
import { RateGate, slots, SpeedMeter } from './pool-rate'
import { fingerprint, transfer, uploadError } from './pool-transfer'

export type PoolTarget = { wsId: string; poolId: string; folder?: string; place: string }
export type PoolJob = PoolTarget & {
  id: string
  file: File
  /** Idempotency key: kept while the server session may still be open. */
  key: string
  /** Modified time of the file the open session began with. */
  modified: number
  /** Content of the file the open session began with. Missing until it is read. */
  fingerprint?: string
  reading?: boolean
  /** Continues an upload from before a page reload. */
  restored?: boolean
  controller: AbortController
  state: 'queued' | 'active' | 'canceling' | 'interrupted' | PoolUpload['state']
  upload?: PoolUpload
  reason?: string
  status?: number
}

export const isPending = (job: PoolJob) => ['queued', 'active', 'canceling'].includes(job.state)
const isFinal = (job: PoolJob) => !!job.upload && job.upload.state !== 'uploading'

// The file may exist in Google after these, so sending it again could duplicate it.
export const canRetryJob = (job: { state: string; reason?: string }) =>
  job.state === 'canceled' ||
  (job.state === 'failed' && !['verification_failed', 'unconfirmed'].includes(job.reason ?? ''))

/** Jobs a user may see: only this workspace's, and none once access is gone. */
export const visibleJobs = (jobs: PoolJob[], wsId: string, allowed: boolean) =>
  allowed ? jobs.filter((job) => job.wsId === wsId) : []

const NOTIFY_MS = 150
const CANCELS = 3

/** Forgets the old session, so the file is sent again from the start. */
function renew(job: PoolJob) {
  job.key = crypto.randomUUID()
  job.modified = job.file.lastModified
  job.upload = undefined
}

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
  private gate: RateGate
  private sizer: ChunkSizer
  private closing = slots(CANCELS)
  private meters = new Map<string, SpeedMeter>()

  constructor(
    api: (target: PoolTarget) => PoolUploadApi,
    notify: (jobs: PoolJob[]) => void,
    settled: (job: PoolJob) => void,
    wait?: Parameters<typeof transfer>[1]['wait'],
    limit = 3,
    chunk?: number
  ) {
    this.api = (target) => {
      const calls = api(target)
      return {
        ...calls,
        // Canceling hundreds of files must not send hundreds of requests at once.
        cancel: (id) =>
          this.closing(async () => {
            await this.gate.ready()
            return calls.cancel(id)
          }),
      }
    }
    this.notify = notify
    this.settled = settled
    this.wait = wait
    this.limit = limit
    this.sizer = new ChunkSizer(chunk)
    this.gate = new RateGate(wait, () => {
      if (!this.gate.held) for (const meter of this.meters.values()) meter.reset()
      this.update()
    })
  }

  private update() {
    clearTimeout(this.timer)
    this.timer = undefined
    this.notify(this.jobs.map((job) => ({ ...job })))
  }

  /** Upload speed in bytes per second and how long requests stay paused, in ms. */
  pace(wsId: string, now: number) {
    return {
      rate: this.meters.get(wsId)?.rate(now) ?? 0,
      held: this.gate.held ? Math.max(1, this.gate.until - now) : 0,
    }
  }

  /** Starts a new measurement unless this workspace is already uploading. */
  private measure(wsId: string) {
    if (this.jobs.some((job) => job.wsId === wsId && isPending(job))) return
    const meter = new SpeedMeter()
    meter.reset()
    this.meters.set(wsId, meter)
  }

  add(files: File[], target: PoolTarget) {
    this.measure(target.wsId)
    for (const file of files) {
      const job: PoolJob = {
        ...target,
        id: crypto.randomUUID(),
        key: crypto.randomUUID(),
        file,
        modified: file.lastModified,
        controller: new AbortController(),
        state: 'queued',
      }
      this.jobs.push(job)
    }
    this.update()
    return this.start()
  }

  /** Continues uploads from before a page reload with the files chosen again. */
  restore(found: { row: PendingUpload; file: File }[]) {
    for (const { row, file } of found) {
      if (this.jobs.some((job) => job.id === row.id)) continue
      this.measure(row.wsId)
      this.jobs.push({
        wsId: row.wsId,
        poolId: row.poolId,
        folder: row.folder,
        place: row.place,
        id: row.id,
        key: row.idempotency_key,
        file,
        modified: row.fileLastModified,
        fingerprint: row.fingerprint,
        restored: true,
        controller: new AbortController(),
        state: 'queued',
        // The server is asked for the real state before anything is sent.
        upload: row.sessionId
          ? {
              id: row.sessionId,
              pool_id: row.poolId,
              size: row.fileSize,
              state: 'uploading',
              offset: row.offset,
              chunk_size: 0,
              account_name: '',
              account_email: '',
              failovers: 0,
              file_id: null,
              reason: '',
            }
          : undefined,
      })
    }
    this.update()
    return this.start()
  }

  /**
   * Closes sessions nobody will continue and returns the rows that are done. The
   * server drops missed ones after a day.
   */
  async discard(rows: PendingUpload[]) {
    const closed = await Promise.all(
      rows.map(async (row) => {
        try {
          if (row.sessionId) await this.api(row).cancel(row.sessionId)
          return true
        } catch (error) {
          return uploadError(error).status === 404
        }
      })
    )
    return rows.filter((_, i) => closed[i])
  }

  /** Changes how many files upload at once. Files already uploading are never interrupted. */
  setLimit(limit: number, chunk = this.sizer.most) {
    this.limit = limit
    this.sizer.most = chunk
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
      // A lower limit lets the current file finish, then retires the extra workers.
      if (this.workers > this.limit) break
      const job = this.jobs.find((j) => j.state === 'queued')
      if (!job) break
      await this.run(job)
    }
    this.workers--
  }

  private settle(job: PoolJob) {
    if (!this.jobs.some((j) => j.poolId === job.poolId && isPending(j))) this.settled(job)
  }

  /** Reads the file while it uploads, so that a later page can prove it is the same. */
  private async identify(job: PoolJob) {
    if (job.fingerprint || job.reading) return
    job.reading = true
    try {
      const ended = () => !isPending(job) && job.state !== 'interrupted'
      job.fingerprint = await fingerprint(job.file, ended)
      this.timer ??= setTimeout(() => this.update(), NOTIFY_MS)
    } catch {
      // Without a fingerprint the upload starts over after a reload.
    } finally {
      job.reading = false
    }
  }

  private async run(job: PoolJob) {
    if (job.state === 'queued') job.state = 'active'
    this.update()
    const { signal } = job.controller
    const send = (signal: AbortSignal) =>
      transfer(this.api(job), {
        file: job.file,
        key: job.key,
        upload: job.upload,
        folder: job.folder,
        signal,
        wait: this.wait,
        gate: this.gate,
        sizer: this.sizer,
        onUpdate: (upload, sent, ms) => {
          job.upload = upload
          if (sent) this.meters.get(job.wsId)?.add(sent, ms)
          this.timer ??= setTimeout(() => this.update(), NOTIFY_MS)
        },
      })
    try {
      let print = job.fingerprint
      if (job.restored && print)
        print = await fingerprint(job.file, () => signal.aborted).catch((error) => {
          if (signal.aborted) return job.fingerprint
          throw error
        })
      const restart = () => {
        renew(job)
        job.fingerprint = print
        void this.identify(job)
      }
      if (!job.restored) void this.identify(job)
      // Bytes of a changed file must never continue the session of the old one.
      const other = !!job.restored && (!print || job.fingerprint !== print)
      const changed = other || job.modified !== job.file.lastModified
      const stale = changed && !!job.upload
      if (changed && !stale) restart()
      let upload = await send(stale ? AbortSignal.abort() : signal)
      // The old session may have ended while the page was closed.
      const ended = canRetryJob({ ...job, state: upload.state, reason: upload.reason })
      if (job.restored && (ended || (stale && other)) && !signal.aborted) {
        restart()
        upload = await send(signal)
      }
      job.restored = false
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
      if (isFinal(job)) renew(job)
      this.measure(job.wsId)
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
