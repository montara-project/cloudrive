import { SimpleDialog } from '@cloudrive/shared/block'
import { Button } from '@cloudrive/shared/ui'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { previewQuery } from '@/lib/api/queries/drive-preview'
import { bindPreviewURL } from '@/lib/api/services/drive-preview'

type Props = {
  wsId: string
  id?: string
  account: string
  fileKey: string
  filename: string
  close: () => void
  download: () => void
}

export function DrivePreview({ wsId, id, account, fileKey, filename, close, download }: Props) {
  const { data, error } = useQuery(previewQuery(wsId, account, fileKey, id))
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!data) return
    return bindPreviewURL(data, setUrl)
  }, [data])
  return (
    <SimpleDialog
      title={filename}
      open
      size="xl"
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      {error ? (
        <p role="alert">{error.message}</p>
      ) : !url || !data ? (
        <p role="status">Loading preview…</p>
      ) : data.type === 'application/pdf' ? (
        <iframe title={filename} className="h-[60vh] w-full" src={url} />
      ) : (
        <img alt={filename} className="mx-auto max-h-[60vh] object-contain" src={url} />
      )}
      <Button className="mt-4" onClick={download}>
        Download
      </Button>
    </SimpleDialog>
  )
}
