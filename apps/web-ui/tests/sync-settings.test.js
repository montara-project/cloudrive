import { expect, test } from 'bun:test'

import {
  accountPage,
  availableActions,
  filterAccounts,
  statuses,
} from '../src/components/block/settings/sync-model'

test('members have no actions and paused accounts only allow resume', () => {
  for (const status of Object.keys(statuses)) expect(availableActions(status, false)).toEqual([])
  expect(availableActions('paused', true)).toEqual(['resume'])
  for (const status of ['failed', 'warning'])
    expect(availableActions(status, true)).toContain('retry')
  for (const status of ['queued', 'indexing', 'indexed'])
    expect(availableActions(status, true)).toEqual(['sync', 'pause', 'reindex'])
})

test('name and provider search combines with status before paging and clamps after live changes', () => {
  const accounts = Array.from({ length: 23 }, (_, i) => ({
    account_id: String(i),
    account_name: 'Team ' + i,
    provider_slug: 'google_drive',
    status: i % 2 ? 'warning' : 'queued',
  }))
  expect(filterAccounts(accounts, ' GOogle drive ', 'warning')).toHaveLength(11)
  expect(filterAccounts(accounts, 'TEAM 22', 'queued')).toEqual([accounts[22]])
  expect(accountPage(accounts, 3).rows).toEqual(accounts.slice(20))
  expect(accountPage(accounts.slice(0, 10), 3).current).toBe(1)
  expect(accountPage([], 2)).toEqual({ current: 1, pages: 1, rows: [] })
})
