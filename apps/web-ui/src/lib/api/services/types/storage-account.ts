import type { PaginateDto } from '@cloudrive/shared/dtos'
import type {
  AxiosDeleteResponse,
  AxiosItemResponse,
  AxiosListResponse,
} from '@cloudrive/shared/types'

import type { Models } from '../../models'

export type ConnectStorageAccountBody = {
  confirm_duplicate?: boolean
  workspace_id: string
  provider_id?: string
  provider_slug?: string
  display_name: string
  account_email?: string
  external_account_id: string
  settings?: Record<string, unknown>
  credentials: Record<string, unknown>
}

export type TestStorageConnectionBody = Pick<
  ConnectStorageAccountBody,
  'workspace_id' | 'provider_id' | 'credentials' | 'settings'
>

export type TestStorageConnectionResponse = { ok: boolean }

// AuthorizeStorageOAuthResponse is the body of POST /v1/storage/oauth/:slug/authorize.
// The frontend redirects the browser to authorization_url; state is opaque.
export type AuthorizeStorageOAuthResponse = {
  provider: string
  authorization_url: string
  state: string
  redirect_uri: string
}

// StorageAccountQuota is the body of GET /v1/storage/accounts/:id/quota.
export type StorageAccountQuota = {
  pending?: boolean
  partial?: boolean
  unavailable?: boolean
  quota_group?: string
  total_bytes: number
  used_bytes: number
}

export type StorageListParams = PaginateDto & { q?: string; provider_id?: string; status?: string }
export type StorageSummary = {
  accounts_total: number
  by_status: Record<string, number>
  by_provider: { provider_id: string; count: number }[]
  quota: { accounts: number; used_bytes: number; total_bytes: number }
  used_only: { accounts: number; used_bytes: number; partial_accounts: number }
  unknown_accounts: number
  oldest_checked_at?: string | null
}

export type StorageAccountResources = {
  summary: (workspaceId: string) => Promise<AxiosItemResponse<StorageSummary>>
  list: (
    workspaceId: string,
    params?: StorageListParams
  ) => Promise<AxiosListResponse<Models.StorageAccount>>
  connect: (reqBody: ConnectStorageAccountBody) => Promise<AxiosItemResponse<Models.StorageAccount>>
  testConnection: (
    reqBody: TestStorageConnectionBody,
    signal?: AbortSignal
  ) => Promise<AxiosItemResponse<TestStorageConnectionResponse>>
  get: (accountId: string) => Promise<AxiosItemResponse<Models.StorageAccount>>
  update: (
    accountId: string,
    reqBody: { display_name?: string; status?: string; settings?: Record<string, unknown> }
  ) => Promise<AxiosItemResponse<Models.StorageAccount>>
  rotate: (
    accountId: string,
    credentials: Record<string, unknown>,
    edit?: { display_name?: string; status?: string; settings?: Record<string, unknown> }
  ) => Promise<AxiosItemResponse<Models.StorageAccount>>
  disconnect: (accountId: string) => Promise<AxiosDeleteResponse>
  authorizeOAuth: (
    providerSlug: string,
    workspaceId: string
  ) => Promise<AxiosItemResponse<AuthorizeStorageOAuthResponse>>
  refreshOAuth: (accountId: string) => Promise<AxiosItemResponse<{ status: string }>>
  quota: (accountId: string) => Promise<AxiosItemResponse<StorageAccountQuota>>
}
