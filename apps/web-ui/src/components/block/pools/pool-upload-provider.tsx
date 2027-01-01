import { useQueryClient } from '@tanstack/react-query'
import { type ReactNode, useEffect, useRef, useState } from 'react'

import { usePoolAccess } from '@/hooks/use-pool-access'
import { poolKey, poolContentsKey } from '@/lib/api/queries/pools'
import { virtualPoolKey } from '@/lib/api/queries/virtual-pools'
import { poolUploadApi } from '@/lib/api/services/pools'
import { virtualPoolServices } from '@/lib/api/services/virtual-pools'

import { type Job, pending, type Send, UploadQueue } from '../drive/upload-queue'
import { uploadSelection, useUploadLifetime } from '../drive/upload-selection'
import { virtualTarget, virtualUploadFailure } from '../virtual-pools/model'
import { isPending, type PoolJob, PoolQueue, visibleJobs } from './pool-queue'
import { matchFiles, type PendingUpload, PendingUploads } from './pool-queue-storage'
import { PoolUploadContext } from './pool-upload-context'
import { PoolUploadDialog } from './pool-upload-dialog'
import { savedMode, uploadModes, useUploadSettings } from './pool-upload-settings'

/** Owns the one pool upload queue, so uploads continue while the user moves between pages. */
export function PoolUploadProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient()
  const lifetime = useUploadLifetime()
  const { userId, wsId, allowed } = usePoolAccess()
  const [jobs, setJobs] = useState<PoolJob[]>([])
  const [request, setRequest] = useState<{ wsId: string; files: File[]; destination?: string }>()
  // The layout remounts this provider for another user, so one user is enough here.
  const [saved] = useState(() => new PendingUploads(userId))
  const [rows, setRows] = useState<PendingUpload[]>([])
  const [queue] = useState(
    () =>
      new PoolQueue(
        ({ wsId, poolId }) => poolUploadApi(wsId, poolId),
        (next) => {
          setJobs(next)
          saved.sync(next)
        },
        ({ wsId, poolId, status }) => {
          // The role may have changed, so read it again before showing anything else.
          if (status === 403) void client.invalidateQueries({ queryKey: ['organizations/members'] })
          for (const queryKey of [
            poolKey(wsId, poolId),
            poolContentsKey(wsId),
            ['drive', wsId],
            ['s3/recent-files', wsId],
          ])
            void client.invalidateQueries({ queryKey })
        },
        undefined,
        uploadModes[savedMode()].files,
        uploadModes[savedMode()].chunk
      )
  )
  const settings = useUploadSettings(queue, jobs.some(isPending))
  useEffect(() => {
    void saved.load().then(async ({ rows, canceling }) => {
      setRows(rows)
      // What could not be closed now is tried again after the next reload.
      saved.remove(await queue.discard(canceling))
    })
  }, [saved, queue])
  const [virtualJobs, setVirtualJobs] = useState<Job[]>([])
  const [virtualQueue] = useState(() => new UploadQueue(setVirtualJobs, virtualUploadFailure))
  const sendVirtual: Send = async ({
    account,
    uploadId,
    key,
    file,
    signal,
    replace,
    onProgress,
  }) => {
    const [ws, id] = account.split('/')
    // A failed upload can still have stored the file, so the folder is read again either way.
    virtualQueue.afterBatch(account, () =>
      client.invalidateQueries({ queryKey: virtualPoolKey(ws) })
    )
    await virtualPoolServices.upload(ws, id, file, {
      key,
      uploadId,
      replace,
      signal,
      onProgress,
    })
  }
  // Hidden jobs keep running for their own workspace, so they still guard the tab.
  const busy =
    jobs.some((job) => isPending(job) || job.state === 'interrupted') || virtualJobs.some(pending)
  useEffect(() => {
    if (!busy) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [busy])
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      queue.cancel()
      virtualQueue.cancel()
    }
  }, [queue, virtualQueue])
  const lost = allowed ? rows.filter((row) => row.wsId === wsId) : []
  const forget = (gone: PendingUpload[]) =>
    setRows((rows) => rows.filter((row) => !gone.includes(row)))
  // A dialog opened for one workspace must never offer another one's pools.
  if (request && (!allowed || request.wsId !== wsId)) setRequest(undefined)
  return (
    <PoolUploadContext
      value={{
        lifetime,
        jobs: visibleJobs(jobs, wsId, allowed),
        queue,
        settings,
        recovery: lost.length
          ? {
              rows: lost,
              resume: async (files) => {
                const { found, unmatched } = await matchFiles(lost, files)
                if (!mounted.current) return 0
                forget(found.map(({ row }) => row))
                void queue.restore(found)
                return unmatched
              },
              clear: () => {
                forget(lost)
                saved.remove(lost)
                void queue.discard(lost)
              },
            }
          : undefined,
        openUpload: allowed
          ? (files = [], destination) => setRequest({ wsId, files, destination })
          : undefined,
        virtual: allowed
          ? {
              jobs: virtualJobs,
              queue: virtualQueue,
              send: sendVirtual,
              upload: (pool, files, prefix) =>
                void uploadSelection(
                  files,
                  prefix,
                  (batch, path) =>
                    void virtualQueue.add(batch, virtualTarget(wsId, pool), path, sendVirtual)
                ),
            }
          : undefined,
      }}
    >
      {children}
      {request && (
        <PoolUploadDialog
          wsId={request.wsId}
          files={request.files}
          destination={request.destination}
          upload={(files, target) => void queue.add(files, target)}
          close={() => setRequest(undefined)}
        />
      )}
    </PoolUploadContext>
  )
}
