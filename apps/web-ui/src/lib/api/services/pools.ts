import { AUTH_STORAGE_KEYS } from '@cloudrive/shared/constants'
import { isAxiosError } from 'axios'

import { env } from '@/config/env'

import type {
  CreatePoolDto,
  CreatePoolFolderDto,
  CreatePoolUploadDto,
  MovePoolFileDto,
  RenamePoolFileDto,
  TrashPoolFileDto,
  UpdatePoolDto,
} from '../dtos/pools'
import type {
  Pool,
  PoolAutoResult,
  PoolDisabled,
  PoolDiscovery,
  PoolDistribution,
  PoolEvent,
  PoolFiles,
  PoolFileSort,
  PoolFolder,
  PoolLocations,
  PoolSuggestions,
  PoolUpload,
} from '../models/pools'
import type { SignedMediaURL } from './drive-preview'

import { ClientFetchApi } from '../client-fetch'

const api = new ClientFetchApi({
  baseURL: String(env.API_URL),
  storageKey: AUTH_STORAGE_KEYS.AUTH_STORAGE,
}).default

type Data<T> = { data: T }
const base = (wsId: string, path = '') => `/v1/workspaces/${wsId}/pools${path}`

const SAFE_PREVIEW_TYPES = new Set([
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
])

export class PoolPreviewError extends Error {
  status?: number
  constructor(message: string, status?: number) {
    super(message)
    this.status = status
  }
}

async function streamToHandle(url: string, folderId: string, handle: FileSystemFileHandle) {
  try {
    const res = await api.get<ReadableStream<Uint8Array>>(url, {
      params: { folder_id: folderId },
      adapter: 'fetch',
      responseType: 'stream',
    })
    await res.data.pipeTo(await handle.createWritable())
  } catch (error) {
    if (isAxiosError(error) && error.response?.data instanceof ReadableStream) {
      const body = await new Response(error.response.data).json().catch(() => null)
      throw new Error(body?.message ?? 'Download failed')
    }
    throw error
  }
}

export const poolServices = {
  locations: async (wsId: string, signal: AbortSignal) =>
    (await api.get<Data<PoolLocations>>(base(wsId, '/locations'), { signal })).data.data,
  list: async (wsId: string, signal: AbortSignal) =>
    (await api.get<Data<Pool[]>>(base(wsId), { signal })).data.data,
  get: async (wsId: string, id: string, signal: AbortSignal) =>
    (await api.get<Data<Pool>>(base(wsId, `/${id}`), { signal })).data.data,
  share: async (wsId: string, id: string, account_id: string) =>
    (await api.post<Data<Pool>>(base(wsId, `/${id}/members/share`), { account_id })).data.data,
  refresh: async (wsId: string, id: string) =>
    (await api.post<Data<Pool>>(base(wsId, `/${id}/refresh`))).data.data,
  auto: async (wsId: string, include_empty: string[] = []) =>
    (await api.post<Data<PoolAutoResult>>(base(wsId, '/auto'), { include_empty })).data.data,
  disabled: async (wsId: string, signal: AbortSignal) =>
    (await api.get<Data<PoolDisabled[]>>(base(wsId, '/disabled'), { signal })).data.data,
  create: async (wsId: string, body: CreatePoolDto) =>
    (await api.post<Data<Pool>>(base(wsId), body)).data.data,
  update: async (wsId: string, id: string, body: UpdatePoolDto) =>
    (await api.patch<Data<Pool>>(base(wsId, `/${id}`), body)).data.data,
  delete: async (wsId: string, id: string) => {
    await api.delete(base(wsId, `/${id}`))
  },
  folders: async (wsId: string, account_id: string, page_token: string, signal: AbortSignal) =>
    (
      await api.get<Data<PoolFolder[]> & { metadata: { next_page_token: string } }>(
        base(wsId, '/folders'),
        { params: { account_id, page_token: page_token || undefined }, signal }
      )
    ).data,
  discover: async (wsId: string, folder: string, signal: AbortSignal) =>
    (await api.get<Data<PoolDiscovery>>(base(wsId, '/discover'), { params: { folder }, signal }))
      .data.data,
  suggestions: async (wsId: string, signal: AbortSignal) =>
    (await api.get<PoolSuggestions>(base(wsId, '/suggestions'), { signal })).data,
  files: async (
    wsId: string,
    id: string,
    params: { folder_id?: string; sort: PoolFileSort; offset: number; limit: number },
    signal: AbortSignal
  ) => (await api.get<PoolFiles>(base(wsId, `/${id}/files`), { params, signal })).data,
  distribution: async (wsId: string, id: string, folder_id: string, signal: AbortSignal) =>
    (
      await api.get<Data<PoolDistribution>>(base(wsId, `/${id}/distribution`), {
        params: { folder_id },
        signal,
      })
    ).data.data,
  createFolder: async (wsId: string, id: string, body: CreatePoolFolderDto, signal?: AbortSignal) =>
    (await api.post<Data<{ id: string }>>(base(wsId, `/${id}/folders`), body, { signal })).data,
  renameFile: async (wsId: string, id: string, fileId: string, body: RenamePoolFileDto) =>
    (await api.patch(base(wsId, `/${id}/files/${encodeURIComponent(fileId)}`), body)).data,
  moveFile: async (wsId: string, id: string, fileId: string, body: MovePoolFileDto) =>
    (await api.patch(base(wsId, `/${id}/files/${encodeURIComponent(fileId)}`), body)).data,
  trashFile: async (wsId: string, id: string, fileId: string, body: TrashPoolFileDto) =>
    (await api.post(base(wsId, `/${id}/files/${encodeURIComponent(fileId)}/trash`), body)).data,
  downloadFile: async (
    wsId: string,
    id: string,
    fileId: string,
    folderId: string,
    filename: string
  ) => {
    const url = base(wsId, `/${id}/files/${encodeURIComponent(fileId)}/download`)
    const picker = (
      window as Window & {
        showSaveFilePicker?: (options: { suggestedName: string }) => Promise<FileSystemFileHandle>
      }
    ).showSaveFilePicker
    if (picker)
      return streamToHandle(url, folderId, await picker.call(window, { suggestedName: filename }))
    if (!navigator.storage?.getDirectory) throw new Error('Download requires browser file storage.')
    const dir = await navigator.storage.getDirectory()
    const tempId = crypto.randomUUID()
    const handle = await dir.getFileHandle(tempId, { create: true })
    try {
      await streamToHandle(url, folderId, handle)
      const link = document.createElement('a')
      link.download = filename
      link.href = URL.createObjectURL(await handle.getFile())
      link.click()
      setTimeout(() => {
        URL.revokeObjectURL(link.href)
        void dir.removeEntry(tempId)
      }, 60_000)
    } catch (error) {
      await dir.removeEntry(tempId)
      throw error
    }
  },
  previewFile: async (
    wsId: string,
    id: string,
    fileId: string,
    folderId: string,
    limit: number,
    signal: AbortSignal
  ) => {
    const url = base(wsId, `/${id}/files/${encodeURIComponent(fileId)}/preview`)
    const tooLarge = `Preview limit is ${limit} MiB. Download the file instead.`
    try {
      const { data } = await api.get<Blob>(url, {
        params: { folder_id: folderId },
        signal,
        responseType: 'blob',
      })
      if (data.size > limit * 1024 * 1024) throw new PoolPreviewError(tooLarge, 413)
      const type = data.type.split(';', 1)[0].trim().toLowerCase()
      if (!SAFE_PREVIEW_TYPES.has(type)) {
        throw new PoolPreviewError(
          'This file type cannot be previewed safely in the app. Download or open it in Google Drive.',
          415
        )
      }
      return data.type === type ? data : data.slice(0, data.size, type)
    } catch (error) {
      if (error instanceof PoolPreviewError) throw error
      if (isAxiosError(error)) {
        const status = error.response?.status
        if (status === 403)
          throw new PoolPreviewError('Access to this file is no longer available.', status)
        if (status === 404)
          throw new PoolPreviewError('This file could not be found in this folder.', status)
        if (status === 409)
          throw new PoolPreviewError(
            'Could not verify this file. Refresh the folder and try again.',
            status
          )
        if (status === 413) throw new PoolPreviewError(tooLarge, status)
        if (status === 415)
          throw new PoolPreviewError(
            'The file contents do not match a supported preview format.',
            status
          )
        throw new PoolPreviewError('Could not load preview.', status)
      }
      throw error
    }
  },
  mediaURL: async (
    wsId: string,
    id: string,
    fileId: string,
    folderId: string,
    signal: AbortSignal
  ): Promise<SignedMediaURL> => {
    const { data } = await api.get<Data<SignedMediaURL>>(
      base(wsId, `/${id}/files/${encodeURIComponent(fileId)}/media-url`),
      { params: { folder_id: folderId }, signal }
    )
    return { ...data.data, url: api.getUri({ url: data.data.url }) }
  },
  mediaStream: async (
    wsId: string,
    id: string,
    fileId: string,
    folderId: string,
    signal: AbortSignal
  ) => {
    const url = base(wsId, `/${id}/files/${encodeURIComponent(fileId)}/preview`)
    try {
      return await api.get<ReadableStream<Uint8Array>>(url, {
        adapter: 'fetch',
        responseType: 'stream',
        signal,
        timeout: 0,
        params: { folder_id: folderId, stream: true },
      })
    } catch (error) {
      if (isAxiosError(error) && error.response?.status === 409) {
        void error.response.data?.cancel?.().catch(() => {})
        throw new PoolPreviewError(
          'Could not verify this file. Refresh the folder and try again.',
          409
        )
      }
      throw error
    }
  },
  history: async (wsId: string, pool_id: string | undefined, page: number, signal: AbortSignal) =>
    (
      await api.get<Data<PoolEvent[]> & { metadata: { total: number } }>(base(wsId, '/history'), {
        params: { pool_id, page },
        signal,
      })
    ).data,
}

export function poolUploadApi(wsId: string, poolId: string) {
  const url = base(wsId, `/${poolId}/uploads`)
  return {
    create: async (body: CreatePoolUploadDto) =>
      (await api.post<Data<PoolUpload>>(url, body)).data.data,
    chunk: async (id: string, offset: number, body: Blob, signal: AbortSignal) =>
      (
        await api.put<Data<PoolUpload>>(`${url}/${id}/chunk`, body, {
          params: { offset },
          headers: { 'Content-Type': 'application/octet-stream' },
          // A dead mobile connection must not hold a chunk for the default 5 minutes.
          timeout: 120_000,
          signal,
        })
      ).data.data,
    status: async (id: string) => (await api.get<Data<PoolUpload>>(`${url}/${id}`)).data.data,
    cancel: async (id: string) =>
      (await api.post<Data<PoolUpload>>(`${url}/${id}/cancel`)).data.data,
  }
}
export type PoolUploadApi = ReturnType<typeof poolUploadApi>
