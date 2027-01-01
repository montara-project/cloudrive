import { useQueryClient, useMutation } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { queries } from '@/lib/api/queries'
import { driveFolders } from '@/lib/api/queries/upload-folders'

import { rememberDestination } from './destination-folder'
import { DriveDestination, type DestinationProps } from './drive-destination'
import { syncStars } from './starred-store'
import { UploadPanel } from './upload-panel'
import { type Job, UploadQueue } from './upload-queue'
import { uploadSelection, useUploadLifetime } from './upload-selection'

export function DriveUploads(props: DestinationProps) {
  const { wsId } = props
  const client = useQueryClient()
  const lifetime = useUploadLifetime()
  const [jobs, setJobs] = useState<Job[]>([])
  const [queue] = useState(() => new UploadQueue(setJobs, undefined, true))
  const execute = queries.drive.execute(wsId, syncStars)
  const { mutateAsync } = useMutation({
    ...execute,
    onSuccess: (...args) => {
      const { account, key } = args[1]
      rememberDestination(wsId, account, key.slice(0, key.lastIndexOf('/') + 1))
      queue.afterBatch(account, async () => {
        await execute.onSuccess?.(...args)
      })
    },
    gcTime: 0,
    retry: false,
    networkMode: 'always',
  })
  useEffect(() => {
    const cancel = () => queue.cancel()
    window.addEventListener('pagehide', cancel)
    return () => {
      window.removeEventListener('pagehide', cancel)
      cancel()
    }
  }, [queue])
  return (
    <div
      className={
        props.context
          ? 'flex items-center gap-3 max-sm:gap-1 max-sm:[&_button]:size-11 max-sm:[&_button]:p-0'
          : 'flex min-w-0 flex-wrap items-center gap-2'
      }
    >
      <DriveDestination
        key={props.context}
        {...props}
        send={(files, target, prefix) => {
          void uploadSelection(
            files,
            prefix,
            (batch, path) => void queue.add(batch, target, path, mutateAsync),
            driveFolders(wsId, target.id),
            () => void client.invalidateQueries({ queryKey: ['drive', wsId] }),
            lifetime()
          )
        }}
      />
      {jobs.length > 0 && <UploadPanel jobs={jobs} queue={queue} send={mutateAsync} />}
    </div>
  )
}
