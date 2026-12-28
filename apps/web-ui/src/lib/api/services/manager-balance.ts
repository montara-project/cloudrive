import type {
  BalancePolicy,
  BalancePolicyBody,
  Ownership,
  OwnershipPreview,
  OwnershipRequest,
  OwnershipResult,
  Proposal,
} from '../dtos/manager-balance'

import { managerHttp } from './manager-http'

export const managerBalance = {
  policies: (ws: string, signal?: AbortSignal) =>
    managerHttp.get<BalancePolicy[]>(ws, 'balance/policies', undefined, signal),
  savePolicy: (ws: string, account: string, body: BalancePolicyBody) =>
    managerHttp.put<BalancePolicy>(ws, `balance/policies/${account}`, body),
  proposals: (ws: string, before: string, limit: number, signal?: AbortSignal) =>
    managerHttp.get<Proposal[]>(
      ws,
      'balance/proposals',
      { before: before || undefined, limit },
      signal
    ),
  proposal: (ws: string, id: string, signal?: AbortSignal) =>
    managerHttp.get<Proposal>(ws, `balance/proposals/${id}`, undefined, signal),
  propose: (ws: string, account: string) =>
    managerHttp.post<Proposal>(ws, 'balance/proposals', { source_account_id: account }),
  approve: (ws: string, id: string, items: string[]) =>
    managerHttp.post<Proposal>(ws, `balance/proposals/${id}/approve`, {
      item_ids: items,
      confirm: true,
    }),
  dismiss: (ws: string, id: string) =>
    managerHttp.post<Proposal>(ws, `balance/proposals/${id}/dismiss`),
  ownership: (ws: string, before: string, limit: number, signal?: AbortSignal) =>
    managerHttp.get<Ownership[]>(
      ws,
      'balance/ownership',
      { before: before || undefined, limit },
      signal
    ),
  previewOwnership: (ws: string, body: OwnershipRequest, signal?: AbortSignal) =>
    managerHttp.post<OwnershipPreview[]>(ws, 'balance/ownership/preview', body, signal),
  requestOwnership: (ws: string, body: OwnershipRequest) =>
    managerHttp.post<OwnershipResult[]>(ws, 'balance/ownership', {
      ...body,
      confirm: 'TRANSFER OWNERSHIP',
    }),
  checkOwnership: (ws: string, id: string) =>
    managerHttp.post<Ownership>(ws, `balance/ownership/${id}/check`),
  acceptOwnership: (ws: string, id: string) =>
    managerHttp.post<Ownership>(ws, `balance/ownership/${id}/accept`, {
      confirm: 'ACCEPT OWNERSHIP',
    }),
  cancelOwnership: (ws: string, id: string) =>
    managerHttp.post<Ownership>(ws, `balance/ownership/${id}/cancel`),
}
