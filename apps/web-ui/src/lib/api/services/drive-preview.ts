import { AUTH_STORAGE_KEYS } from '@cloudrive/shared/constants'
import { isAxiosError } from 'axios'

import { env } from '@/config/env'

import { ClientFetchApi } from '../client-fetch'

const api = new ClientFetchApi({
  baseURL: String(env.API_URL),
  storageKey: AUTH_STORAGE_KEYS.AUTH_STORAGE,
}).default

export async function previewFile(
  wsId: string,
  account: string,
  key: string,
  signal: AbortSignal,
  id?: string
) {
  const limitMessage = 'Preview limit is 16 MiB. Download the file instead.'
  try {
    const { data } = await api.get<Blob>(`/v1/workspaces/${wsId}/drive/${account}/download`, {
      params: { key, id, preview: true },
      signal,
      responseType: 'blob',
    })
    if (data.size > 16 * 1024 * 1024) throw new Error(limitMessage)
    if (
      !['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf'].includes(data.type)
    )
      throw new Error('Unsupported preview format.')
    return data
  } catch (error) {
    if (isAxiosError(error)) {
      if (error.response?.status === 413) throw new Error(limitMessage)
      if (error.response?.status === 415) throw new Error('Unsupported preview format.')
      throw new Error('Could not load preview.')
    }
    throw error
  }
}

export function bindPreviewURL(blob: Blob, display: (url: string) => void) {
  const url = URL.createObjectURL(blob)
  display(url)
  return () => URL.revokeObjectURL(url)
}
