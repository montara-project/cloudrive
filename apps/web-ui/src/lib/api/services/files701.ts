import { AUTH_STORAGE_KEYS } from '@cloudrive/shared/constants'
import axios from 'axios'

import { env } from '@/config/env'

import type { DriveEntry } from './types/s3'

import { getAccessToken } from '../../auth/auth-client'
import { ClientFetchApi } from '../client-fetch'

export type Action701 =
  | 'rename'
  | 'move'
  | 'trash'
  | 'star'
  | 'unstar'
  | 'copy'
  | 'duplicate'
  | 'shortcut'
  | 'restore'
  | 'delete'
export type Change701 = {
  action: Action701
  id: string
  parent_id?: string
  key: string
  name?: string
  destination?: string
  folder_id?: string
  confirm?: string
}
type Listing = { entries: DriveEntry[]; ids: string[] | null; next_token: string; partial: boolean }
const api = new ClientFetchApi({
  baseURL: String(env.API_URL),
  storageKey: AUTH_STORAGE_KEYS.AUTH_STORAGE,
}).default
function base(ws: string, account: string) {
  return `/v1/workspaces/${encodeURIComponent(ws)}/drive/${encodeURIComponent(account)}/files`
}
export async function children701(
  ws: string,
  account: string,
  id: string,
  prefix: string,
  token: string,
  signal: AbortSignal
) {
  const { data } = await api.get<{ data: Listing }>(base(ws, account) + '/children', {
    params: { id, prefix, token },
    signal,
  })
  return { data: data.data.entries, metadata: { ...data.data, total: undefined } }
}

// An ambiguous response must never replay a copy or deletion after refresh.
export async function change701(ws: string, account: string, body: Change701) {
  const token = await getAccessToken()
  if (!token) throw new Error('Sign in again')
  const result = await axios.post<{ data: { ok: boolean } }>(base(ws, account) + '/change', body, {
    baseURL: String(env.API_URL),
    timeout: 130_000,
    headers: { Authorization: 'Bearer ' + token },
  })
  if (result.data?.data?.ok !== true) throw new Error('Unconfirmed change')
}
