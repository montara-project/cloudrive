import { AUTH_STORAGE_KEYS } from '@cloudrive/shared/constants'

import { env } from '@/config/env'

import { ClientFetchApi } from '../client-fetch'

export type ToolFile = {
  id: string
  name: string
  mimeType: string
  headRevisionId?: string
  modifiedTime: string
  parents?: string[]
  capabilities: { canReadRevisions: boolean; canDownload: boolean; canModifyContent: boolean }
}
export type Revision704 = {
  id: string
  modifiedTime: string
  size: string
  keepForever: boolean
  mimeType: string
}
export type Page704 = {
  files?: ToolFile[]
  incompleteSearch?: boolean
  revisions?: Revision704[]
  events?: { action: string; time: string }[]
  nextPageToken?: string
}
export type Restore704 = {
  id: string
  confirm: string
  revision: string
  head: string
  pin: boolean
}
export type Filters704 = {
  name: string
  text: string
  owner: string
  kind: string
  after: string
  before: string
  starred: string
}
const api = new ClientFetchApi({ baseURL: env.API_URL, storageKey: AUTH_STORAGE_KEYS.AUTH_STORAGE })
  .default
export function tools704(ws: string, account: string) {
  const base =
    '/v1/workspaces/' + encodeURIComponent(ws) + '/drive/' + encodeURIComponent(account) + '/tools/'
  return {
    async get<T>(op: string, params: Record<string, string>, signal: AbortSignal) {
      return (await api.get<{ data: T }>(base + op, { params, signal })).data.data
    },
    async download(id: string, format: string) {
      return (
        await api.get<Blob>(base + 'export', { params: { id, format }, responseType: 'blob' })
      ).data
    },
    async restore(body: Restore704) {
      await api.post(base + 'restore', body)
    },
  }
}
