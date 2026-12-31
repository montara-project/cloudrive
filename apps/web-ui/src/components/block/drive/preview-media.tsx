import { useCallback } from 'react'

import { mediaStream, mediaURL } from '@/lib/api/services/drive-preview'

import { collectLimited } from './preview-audio-peaks'
import SignedMedia from './preview-signed-media'

export default function Media({
  kind,
  ws,
  account,
  fileKey,
  id,
  readPath,
  fileSize,
}: {
  kind: 'audio' | 'video'
  ws: string
  account: string
  fileKey: string
  id: string
  readPath?: string
  fileSize?: number | null
}) {
  const sign = useCallback(
    (signal: AbortSignal) => mediaURL(ws, account, fileKey, id, signal, readPath),
    [ws, account, fileKey, id, readPath]
  )
  const loadWave = useCallback(
    async (signal: AbortSignal) =>
      collectLimited((await mediaStream(ws, account, fileKey, id, signal, readPath)).data, signal),
    [ws, account, fileKey, id, readPath]
  )
  return (
    <SignedMedia kind={kind} label={fileKey} fileSize={fileSize} sign={sign} loadWave={loadWave} />
  )
}
