import { AUTH_STORAGE_KEYS } from '@cloudrive/shared/constants'
import { isAxiosError } from 'axios'

import { env } from '@/config/env'

import { ClientFetchApi } from '../client-fetch'

const api = new ClientFetchApi({
  baseURL: String(env.API_URL),
  storageKey: AUTH_STORAGE_KEYS.AUTH_STORAGE,
}).default

const endpoint = (ws: string, account: string) => `/v1/workspaces/${ws}/drive/${account}/download`

export class PreviewConflictError extends Error {
  constructor() {
    super(
      'Could not verify the selected file for preview. Refresh the folder and select the file again.'
    )
  }
}

export type SignedMediaURL = { url: string; expires_in: number }

// The API returns its own path; getUri puts the configured API origin in front.
export async function mediaURL(
  ws: string,
  account: string,
  key: string,
  id: string,
  signal: AbortSignal,
  readPath?: string
): Promise<SignedMediaURL> {
  const { data } = await api.get<{ data: SignedMediaURL }>(
    `/v1/workspaces/${ws}/drive/${account}/media-url`,
    { params: { key, id, read_path: readPath }, signal }
  )
  return { ...data.data, url: api.getUri({ url: data.data.url }) }
}

export async function mediaStream(
  ws: string,
  account: string,
  key: string,
  id: string,
  signal: AbortSignal,
  readPath?: string
) {
  try {
    return await api.get<ReadableStream<Uint8Array>>(endpoint(ws, account), {
      adapter: 'fetch',
      responseType: 'stream',
      signal,
      timeout: 0,
      params: { key, id, read_path: readPath, preview: true, stream: true },
    })
  } catch (error) {
    if (isAxiosError(error) && error.response?.status === 409) {
      void error.response.data?.cancel?.().catch(() => {})
      throw new PreviewConflictError()
    }
    throw error
  }
}

export async function previewFile(
  ws: string,
  account: string,
  key: string,
  signal: AbortSignal,
  id: string,
  limit: number,
  thumbnail: boolean,
  readPath?: string
) {
  const message = `Preview limit is ${limit} MiB. Download the file instead.`
  try {
    const { data } = await api.get<Blob>(endpoint(ws, account), {
      params: { key, id, read_path: readPath, preview: true, thumbnail },
      signal,
      responseType: 'blob',
    })
    if (data.size > limit * 1024 * 1024) throw Error(message)
    // A proxy may append a charset. Pass only the validated media type
    // to the renderer, which still performs its own decoding checks.
    const type = data.type.split(';', 1)[0].trim().toLowerCase()
    if (
      ![
        'application/pdf',
        'application/zip',
        'application/octet-stream',
        'image/png',
        'image/jpeg',
        'image/gif',
        'image/webp',
        'image/bmp',
        'image/x-icon',
        'image/avif',
        'text/plain',
      ].includes(type)
    )
      throw Error('Unsupported preview format.')
    return data.type === type ? data : data.slice(0, data.size, type)
  } catch (error) {
    if (isAxiosError(error)) {
      if (error.response?.status === 409) throw new PreviewConflictError()
      if (error.response?.status === 413) throw Error(message)
      if (error.response?.status === 415)
        throw Error('The file contents do not match a supported preview format.')
      throw Error('Could not load preview.')
    }
    throw error
  }
}

export function bindPreviewURL(blob: Blob, display: (url: string) => void) {
  const url = URL.createObjectURL(blob)
  display(url)
  return () => URL.revokeObjectURL(url)
}
