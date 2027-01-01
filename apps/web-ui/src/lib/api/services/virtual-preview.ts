import { fetchMediaStream, fetchMediaURL, fetchPreview } from './drive-preview'

const url = (ws: string, id: string, path: string) =>
  `/v1/workspaces/${encodeURIComponent(ws)}/virtual-pools/${encodeURIComponent(id)}/${path}`

export const virtualPreviewServices = {
  previewFile: (ws: string, id: string, key: string, limit: number, signal: AbortSignal) =>
    fetchPreview(url(ws, id, 'download'), { key }, signal, limit),
  mediaURL: (ws: string, id: string, key: string, signal: AbortSignal) =>
    fetchMediaURL(url(ws, id, 'media-url'), { key }, signal),
  mediaStream: (ws: string, id: string, key: string, signal: AbortSignal) =>
    fetchMediaStream(url(ws, id, 'download'), { key }, signal),
}
