import { createContext, useContext } from 'react'

import type { VirtualPool } from '@/lib/api/models/virtual-pools'

import type { Job, Send, UploadQueue } from '../drive/upload-queue'
import type { PoolJob, PoolQueue } from './pool-queue'
import type { PendingUpload } from './pool-queue-storage'
import type { UploadSettings } from './pool-upload-settings'

type PoolUploads = {
  lifetime?: () => AbortSignal | undefined
  /** Only the active workspace's jobs. Empty without access. */
  jobs: PoolJob[]
  queue?: PoolQueue
  settings?: UploadSettings
  /** Uploads of this workspace that a page reload interrupted. Missing when there are none. */
  recovery?: {
    rows: PendingUpload[]
    /** Continues the uploads these files belong to and returns how many files matched none. */
    resume: (files: File[]) => Promise<number>
    clear: () => void
  }
  /** Opens the destination dialog, with a pool already picked when `destination` is a pool ref. Missing when the user cannot use virtual drives here. */
  openUpload?: (files?: File[], destination?: string) => void
  /** Uploads to cross-provider pools. Missing without access. */
  virtual?: {
    /** Every workspace's jobs. */
    jobs: Job[]
    queue: UploadQueue
    send: Send
    upload: (pool: Pick<VirtualPool, 'id' | 'name'>, files: File[], prefix: string) => void
  }
}

export const PoolUploadContext = createContext<PoolUploads>({ jobs: [] })
export const usePoolUploads = () => useContext(PoolUploadContext)
