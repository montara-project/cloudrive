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

// Only display known public API messages. A proxy or provider can also send
// JSON with a message containing credentials, internal URLs or markup.
const publicMessages = new Set([
  // Keep in sync with b2Failure in the API connector.
  'Backblaze B2 could not accept the upload. Check the bucket and connection.',
  'Backblaze B2 denied access. Check the application key and bucket read and write permissions.',
  'Backblaze B2 rejected the request signature. Check the region, credentials and server clock.',
  'Backblaze B2 rejected the upload checksum. Retry the upload.',
  'Backblaze B2 rejected the multipart upload. Check the endpoint and file size.',
  'Backblaze B2 could not find the bucket. Check the storage settings.',
  'Backblaze B2 is busy. Try again later.',
  'Backblaze B2 storage limit reached. Check the account limits.',
  'Could not verify whether the file exists on Backblaze B2. Check read access.',
  'The upload ended before all file data was received.',
  'The Backblaze B2 upload was interrupted. Check the connection.',
  'Backblaze B2 did not confirm the upload. Refresh the folder before retrying.',

  'Invalid name or destination folder',
  'Operation unavailable for this file or account',
  'File or destination folder not found',
  'Google Drive quota exceeded. Check available storage or try again later.',
  'Could not connect to storage account',
  'Storage provider could not complete the operation',
  'Upload requires a known size of at most 64 MiB',
])

function uploadFailure(error: unknown) {
  if (!isAxiosError(error)) return 'Upload failed.'
  const { response, code } = error
  if (response?.status) {
    const { status, data } = response
    if (publicMessages.has(data?.message)) return data.message + ' (HTTP ' + status + ')'
    if (status === 403) return 'Upload denied (HTTP 403).'
    if (status === 413) return 'Upload too large (HTTP 413).'
    if (status === 429) return 'Too many requests (HTTP 429). Try again later.'
    return `Upload failed (HTTP ${status}).`
  }
  if (code === 'ECONNABORTED' || code === 'ETIMEDOUT')
    return 'Upload timed out. Check the destination before retrying.'
  if (code === 'ERR_NETWORK' || error.request)
    return 'No response available. Check the destination before retrying.'
  return 'Upload failed.'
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
        file,
        target: { ...target },
        key: prefix + file.name,
        controller: new AbortController(),
        sent: 0,
        state: file.size > 64 * 1024 * 1024 ? 'oversize' : 'queued',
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
    job.state = 'sending'
    this.update()
    try {
      await send({
        action: 'upload',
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
          if (job.state !== 'sending') return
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
      job.reason = uploadFailure(error)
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
