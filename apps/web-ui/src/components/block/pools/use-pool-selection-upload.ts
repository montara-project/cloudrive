import { useQueryClient } from '@tanstack/react-query'

import type { Pool } from '@/lib/api/models/pools'

import { poolContentsKey, poolKey } from '@/lib/api/queries/pools'
import { poolFolders } from '@/lib/api/queries/upload-folders'

import type { PoolTarget } from './pool-queue'

import { uploadSelection } from '../drive/upload-selection'
import { poolUploadTarget } from './pool-model'
import { usePoolUploads } from './pool-upload-context'

export function usePoolSelectionUpload(
  wsId: string,
  pool: Pool,
  folderId: string,
  crumbs: { name: string }[],
  upload: (files: File[], target: PoolTarget) => void
) {
  const client = useQueryClient()
  const { lifetime } = usePoolUploads()
  const target = poolUploadTarget(wsId, pool, folderId, crumbs)
  return (files: File[]) =>
    void uploadSelection(
      files,
      folderId,
      (batch, folder, path) => {
        upload(
          batch,
          path
            ? { ...target, folder, place: target.place + ' / ' + path.split('/').join(' / ') }
            : target
        )
      },
      poolFolders(wsId, pool.id),
      () => {
        void client.invalidateQueries({ queryKey: poolKey(wsId, pool.id) })
        void client.invalidateQueries({ queryKey: poolContentsKey(wsId) })
      },
      lifetime?.()
    )
}
