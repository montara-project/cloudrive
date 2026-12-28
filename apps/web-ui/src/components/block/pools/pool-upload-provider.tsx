import { useQueryClient } from '@tanstack/react-query'
import { type ReactNode, useEffect, useState } from 'react'

import { usePoolAccess } from '@/hooks/use-pool-access'
import { poolKey } from '@/lib/api/queries/pools'
import { poolUploadApi } from '@/lib/api/services/pools'

import { isPending, type PoolJob, PoolQueue, visibleJobs } from './pool-queue'
import { PoolUploadContext } from './pool-upload-context'
import { PoolUploadDialog } from './pool-upload-dialog'

/** Owns the one pool upload queue, so uploads continue while the user moves between pages. */
export function PoolUploadProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient()
  const { wsId, allowed } = usePoolAccess()
  const [jobs, setJobs] = useState<PoolJob[]>([])
  const [request, setRequest] = useState<{ wsId: string; files: File[] }>()
  const [queue] = useState(
    () =>
      new PoolQueue(
        ({ wsId, poolId }) => poolUploadApi(wsId, poolId),
        setJobs,
        ({ wsId, poolId, status }) => {
          // The role may have changed, so read it again before showing anything else.
          if (status === 403) void client.invalidateQueries({ queryKey: ['organizations/members'] })
          for (const queryKey of [
            poolKey(wsId, poolId),
            ['drive', wsId],
            ['s3/recent-files', wsId],
          ])
            void client.invalidateQueries({ queryKey })
        }
      )
  )
  // Hidden jobs keep running for their own workspace, so they still guard the tab.
  const busy = jobs.some((job) => isPending(job) || job.state === 'interrupted')
  useEffect(() => {
    if (!busy) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [busy])
  useEffect(() => () => queue.cancel(), [queue])
  // A dialog opened for one workspace must never offer another one's pools.
  if (request && (!allowed || request.wsId !== wsId)) setRequest(undefined)
  return (
    <PoolUploadContext
      value={{
        jobs: visibleJobs(jobs, wsId, allowed),
        queue,
        openUpload: allowed ? (files = []) => setRequest({ wsId, files }) : undefined,
      }}
    >
      {children}
      {request && (
        <PoolUploadDialog
          wsId={request.wsId}
          files={request.files}
          upload={(files, target) => void queue.add(files, target)}
          close={() => setRequest(undefined)}
        />
      )}
    </PoolUploadContext>
  )
}
