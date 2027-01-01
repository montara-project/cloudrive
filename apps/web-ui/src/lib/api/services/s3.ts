import { AUTH_STORAGE_KEYS } from '@cloudrive/shared/constants'
import { isAxiosError } from 'axios'

import { env } from '@/config/env'

import type { DriveResources, S3BucketResources, S3CredentialResources } from './types/s3'

import { ClientFetchApi } from '../client-fetch'
import { driveUpload } from './drive-upload'

const api = new ClientFetchApi({
  baseURL: String(env.API_URL),
  storageKey: AUTH_STORAGE_KEYS.AUTH_STORAGE,
}).default

// Credentials — secret_key is returned once on creation, never again.
const s3CredentialResources = (): S3CredentialResources => {
  return {
    list: (wsId, params) => {
      return api.get(`/v1/workspaces/${wsId}/s3/credentials`, { params })
    },
    create: (wsId, reqBody) => {
      return api.post(`/v1/workspaces/${wsId}/s3/credentials`, reqBody)
    },
    revoke: (wsId, credentialId) => {
      return api.delete(`/v1/workspaces/${wsId}/s3/credentials/${credentialId}`)
    },
  }
}

const s3BucketResources = (): S3BucketResources => {
  return {
    config: () => api.get('/v1/s3/config'),
    list: (wsId, params) => {
      return api.get(`/v1/workspaces/${wsId}/s3/buckets`, { params })
    },
    create: (wsId, reqBody) => {
      return api.post(`/v1/workspaces/${wsId}/s3/buckets`, reqBody)
    },
    delete: (wsId, bucketId) => {
      return api.delete(`/v1/workspaces/${wsId}/s3/buckets/${bucketId}`)
    },
    recentFiles: (wsId, params) => {
      return api.get(`/v1/workspaces/${wsId}/s3/recent-files`, { params })
    },
  }
}

// Axios uses the fetch adapter for a ReadableStream. Stage on disk so even
// browsers without showSaveFilePicker can save an authenticated download.
export async function download(
  url: string,
  key: string,
  filename: string,
  fileId?: string,
  readPath?: string
) {
  const picker = (
    window as Window & {
      showSaveFilePicker?: (options: { suggestedName: string }) => Promise<FileSystemFileHandle>
    }
  ).showSaveFilePicker
  const stream = async (handle: FileSystemFileHandle) => {
    try {
      const res = await api.get<ReadableStream<Uint8Array>>(url, {
        params: { key, id: fileId, read_path: readPath },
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
  if (picker) return stream(await picker.call(window, { suggestedName: filename }))
  if (!navigator.storage?.getDirectory) throw new Error('Download requires browser file storage.')
  const dir = await navigator.storage.getDirectory()
  const id = crypto.randomUUID()
  const handle = await dir.getFileHandle(id, { create: true })
  try {
    await stream(handle)
    const link = document.createElement('a')
    link.download = filename
    link.href = URL.createObjectURL(await handle.getFile())
    link.click()
    setTimeout(() => {
      URL.revokeObjectURL(link.href)
      void dir.removeEntry(id)
    }, 60_000)
  } catch (error) {
    await dir.removeEntry(id)
    throw error
  }
}

// My Drive — browse provider accounts' drives one level at a time.
const driveResources = (): DriveResources => {
  return {
    star: async (wsId, { account, ...body }) => {
      await api.patch(`/v1/workspaces/${wsId}/drive/${account}/star`, body)
    },
    syncMonitor: (wsId, signal) =>
      api.get(`/v1/workspaces/${wsId}/drive/categories/status`, {
        params: { monitor: 1 },
        signal,
        headers: { Accept: 'application/json' },
        timeout: 10000,
      }),
    categoryStream: (wsId, params, signal) =>
      api.get(`/v1/workspaces/${wsId}/drive/categories/status`, {
        params,
        signal,
        adapter: 'fetch',
        responseType: 'stream',
        headers: { Accept: 'text/event-stream' },
        timeout: 0,
      }),
    categoryStatus: (wsId, params, signal) =>
      api.get(`/v1/workspaces/${wsId}/drive/categories/status`, {
        params,
        signal,
        headers: { Accept: 'application/json' },
        timeout: 10000,
      }),
    categories: (wsId, params, signal) =>
      api.get(`/v1/workspaces/${wsId}/drive/categories`, { params, signal, timeout: 15_000 }),
    search: (wsId, params, signal) =>
      api.get(`/v1/workspaces/${wsId}/drive/search`, { params, signal }),
    metadata: (wsId, params, signal) => api.get(`/v1/workspaces/${wsId}/drive`, { params, signal }),
    execute: async (wsId, request) => {
      const { account, action, key } = request
      const url = `/v1/workspaces/${wsId}/drive/${account}/${action}`
      const params = { key, id: request.id }
      switch (request.action) {
        case 'download':
          return download(url, key, request.filename, request.id, request.readPath)
        case 'upload': {
          if (
            request.uploadId &&
            !request.keepBoth &&
            !request.replace &&
            (await driveUpload(api, url + 's', request))
          )
            break
          const { data } = await api.put<{ key: string } | ''>(url, request.file, {
            params: {
              ...params,
              keepBoth: request.keepBoth || undefined,
              replace: (!request.keepBoth && request.replace) || undefined,
            },
            signal: request.signal,
            onUploadProgress: ({ loaded }) => request.onProgress?.(loaded),
            headers: { 'Content-Type': 'application/octet-stream' },
          })
          if (data) request.onSaved?.(data.key)
          break
        }
        case 'restore':
          await api.patch(url, null, { params })
          break
        case 'folder':
          await api.post(url, null, { params, signal: request.signal })
          break
        case 'move':
        case 'rename':
          await api.patch(url, null, { params: { ...params, destination: request.destination } })
          break
        default:
          await api.delete(url, { params })
      }
    },
    list: (wsId, params, signal) => {
      return api.get(`/v1/workspaces/${wsId}/drive`, {
        signal,
        params: {
          prefix: params?.prefix || undefined,
          account: params?.account || undefined,
          accounts: params?.accounts || undefined,
          providers: params?.providers || undefined,
          offset: params?.offset,
          limit: params?.limit,
        },
      })
    },
  }
}

export const s3Services = {
  credentials: s3CredentialResources(),
  buckets: s3BucketResources(),
  drive: driveResources(),
}
