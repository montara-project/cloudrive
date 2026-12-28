import { expect, test } from 'bun:test'

import { loadAccounts } from '../src/lib/api/queries/load-accounts'

test('loads 250 accounts in server order in three requests', async () => {
  const calls = []
  const accounts = Array.from({ length: 250 }, (_, id) => ({ id }))
  const result = await loadAccounts('workspace', async (ws, { offset, limit }) => {
    expect(ws).toBe('workspace')
    expect(limit).toBe(100)
    calls.push(offset)
    return {
      data: { data: accounts.slice(offset, offset + limit), metadata: { total: accounts.length } },
    }
  })
  expect(calls).toEqual([0, 100, 200])
  expect(result.data).toEqual(accounts)
})
