import { useWorkspaceContext } from '@/hooks/use-workspace-context'

import { UploadPanel } from '../drive/upload-panel'
import { usePoolUploads } from '../pools/pool-upload-context'

/** Takes its own row under the page, like the shared pool uploads. */
export function VirtualPoolUploads() {
  const { wsId } = useWorkspaceContext()
  const { virtual } = usePoolUploads()
  const jobs = virtual?.jobs.filter((job) => job.target.workspace === wsId) ?? []
  if (!virtual || !jobs.length) return null
  return (
    <UploadPanel
      key={wsId}
      jobs={jobs}
      queue={virtual.queue}
      send={virtual.send}
      label="Virtual pool uploads"
      title="Virtual pool uploads"
      hint="You can use other pages. Closing this tab or signing out stops uploads."
      // The server has no numbered copies for pools.
      keepBoth={false}
      className="max-h-[35dvh] shrink-0 overflow-y-auto border-t bg-card px-2 text-sm"
    />
  )
}
