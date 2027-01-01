import type {
  CapacityAccount,
  CapacityAlert,
  CapacityHistory,
  CapacityLimitsBody,
  CapacityOverview,
} from '../dtos/manager-capacity'

import { managerHttp } from './manager-http'

export const managerCapacity = {
  overview: (ws: string, signal?: AbortSignal) =>
    managerHttp.get<CapacityOverview>(ws, 'capacity', undefined, signal),
  alerts: (ws: string, signal?: AbortSignal) =>
    managerHttp.get<CapacityAlert[]>(ws, 'capacity/alerts', undefined, signal),
  refresh: (ws: string, accounts: string[]) =>
    managerHttp.post<CapacityOverview>(ws, 'capacity/refresh', { account_ids: accounts }),
  save: (ws: string, account: string, body: CapacityLimitsBody) =>
    managerHttp.put<CapacityAccount>(ws, `capacity/accounts/${account}`, body),
  history: (ws: string, account: string, days: number, signal?: AbortSignal) =>
    managerHttp.get<CapacityHistory>(ws, `capacity/accounts/${account}/history`, { days }, signal),
}
