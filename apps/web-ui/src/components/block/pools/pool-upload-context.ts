import { createContext, useContext } from 'react'

import type { PoolJob, PoolQueue } from './pool-queue'

type PoolUploads = {
  /** Only the active workspace's jobs. Empty without access. */
  jobs: PoolJob[]
  queue?: PoolQueue
  /** Opens the destination dialog. Missing when the user cannot use virtual drives here. */
  openUpload?: (files?: File[]) => void
}

export const PoolUploadContext = createContext<PoolUploads>({ jobs: [] })
export const usePoolUploads = () => useContext(PoolUploadContext)
