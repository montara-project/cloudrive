import axios from 'axios'

import { env } from '@/config/env'

import type { DropInfo } from '../models/upload-link'
import type { PoolUploadApi } from './pools'

export const validToken = (token: string) => /^[a-f0-9]{64}$/.test(token)

/** The password travels in the header too, so it never appears in a URL or log. */
export function shareAuth(token: string, password = '') {
  if (!password) return 'Share ' + token
  const bytes = String.fromCharCode(...new TextEncoder().encode(password))
  return `Share ${token} ${btoa(bytes).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')}`
}

/**
 * Uploads through a drop link, for `transfer`. The server leaves account,
 * folder and file IDs out of these answers.
 */
export function dropApi(token: string): PoolUploadApi & { info: () => Promise<DropInfo> } {
  // Without the interceptors of the signed-in client: visitors have no session.
  const api = axios.create({
    baseURL: env.API_URL,
    timeout: 120_000,
    headers: { Authorization: shareAuth(token) },
  })
  const base = '/v1/public-links/drop'
  const url = base + '/uploads'
  return {
    info: async () => (await api.get(base)).data.data,
    create: async (body) => (await api.post(url, body)).data.data,
    chunk: async (id, offset, body, signal) =>
      (
        await api.put(`${url}/${id}/chunk`, body, {
          params: { offset },
          headers: { 'Content-Type': 'application/octet-stream' },
          signal,
        })
      ).data.data,
    status: async (id) => (await api.get(`${url}/${id}`)).data.data,
    cancel: async (id) => (await api.post(`${url}/${id}/cancel`)).data.data,
  }
}
