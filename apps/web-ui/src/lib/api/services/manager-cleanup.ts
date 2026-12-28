import type {
  CleanupFilters,
  CleanupItem,
  CleanupListCategory,
  CleanupPage,
  CleanupResult,
  CleanupScan,
  CleanupSummary,
  CleanupTarget,
  DuplicateGroup,
  FolderUsage,
} from '../dtos/manager-cleanup'

import { managerHttp } from './manager-http'

const known = (params: object) =>
  Object.fromEntries(Object.entries(params).filter(([, value]) => value !== ''))

export const managerCleanup = {
  scan: (ws: string, start: boolean, signal?: AbortSignal) =>
    managerHttp.post<{ done: boolean; accounts: CleanupScan[] }>(
      ws,
      'cleanup/scan',
      { start },
      signal
    ),
  summary: (ws: string, filters: CleanupFilters, signal?: AbortSignal) =>
    managerHttp.get<CleanupSummary>(ws, 'cleanup/summary', known(filters), signal),
  items: (
    ws: string,
    category: CleanupListCategory,
    filters: CleanupFilters,
    cursor: string,
    signal?: AbortSignal
  ) =>
    managerHttp.page<CleanupPage<CleanupItem>>(
      ws,
      'cleanup/items',
      known({ ...filters, category, limit: 50, cursor }),
      signal
    ),
  duplicates: (ws: string, account: string, cursor: string, signal?: AbortSignal) =>
    managerHttp.page<CleanupPage<DuplicateGroup>>(
      ws,
      'cleanup/duplicates',
      known({ account_id: account, limit: 20, cursor }),
      signal
    ),
  folders: (ws: string, account: string, parent: string, signal?: AbortSignal) =>
    managerHttp.page<CleanupPage<FolderUsage>>(
      ws,
      'cleanup/folders',
      known({ account_id: account, parent }),
      signal
    ),
  act: (ws: string, action: 'trash' | 'restore', category: string, items: CleanupTarget[]) =>
    managerHttp.post<CleanupResult[]>(ws, 'cleanup/actions', {
      action,
      category,
      confirm: true,
      items,
    }),
  remove: (ws: string, items: CleanupTarget[]) =>
    managerHttp.post<CleanupResult[]>(ws, 'cleanup/delete', {
      confirm: 'DELETE PERMANENTLY',
      items,
    }),
}
