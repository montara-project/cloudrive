import { useMemo, useState } from 'react'

import type { VirtualEntry } from '@/lib/api/models/virtual-pools'

import { virtualPoolQueries } from '@/lib/api/queries/virtual-pools'
import { virtualPreviewServices } from '@/lib/api/services/virtual-preview'

import { PreviewDialog, type PreviewSource } from '../pools/pool-preview'

const toFile = (entry: VirtualEntry) => ({
  id: entry.key,
  name: entry.name,
  mime_type: entry.content_type,
  size_bytes: entry.size,
  entry,
})

export function VirtualPreview({
  wsId,
  poolId,
  entry,
  entries,
  downloadingKey,
  download,
  close,
}: {
  wsId: string
  poolId: string
  entry: VirtualEntry
  entries: VirtualEntry[]
  downloadingKey: string | null
  download: (entry: VirtualEntry) => void
  close: () => void
}) {
  const source = useMemo<PreviewSource>(
    () => ({
      preview: (key, limit) => virtualPoolQueries.preview(wsId, poolId, key, limit),
      mediaURL: (key, signal) => virtualPreviewServices.mediaURL(wsId, poolId, key, signal),
      mediaStream: (key, signal) => virtualPreviewServices.mediaStream(wsId, poolId, key, signal),
    }),
    [wsId, poolId]
  )
  const [files] = useState(() => entries.filter((e) => e.type === 'file').map(toFile))
  return (
    <PreviewDialog
      source={source}
      entry={files.find((file) => file.id === entry.key) ?? toFile(entry)}
      entries={files}
      downloadingId={downloadingKey}
      onDownload={(file) => download(file.entry)}
      close={close}
    />
  )
}
