import { expect, test } from 'bun:test'

import { loadAccounts } from '../src/lib/api/queries/load-accounts'
import { loadStars } from '../src/lib/api/queries/starred'

test('shared listings retain the same file across accounts, page and report partial access', async () => {
  const calls = []
  const result = await loadStars(
    'ws',
    ['a', 'b', 'c'],
    new AbortController().signal,
    async (_, { account, view, token }) => {
      calls.push([account, view, token])
      if (account === 'c') throw new Error('Disconnected')
      return {
        data: {
          data: [{ id: token || 'common', account_id: account }],
          metadata: { next_token: account === 'a' ? 'next' : '' },
        },
      }
    },
    'shared'
  )
  expect(result.partial).toBe(true)
  expect(result.entries.map((e) => e.account_id + ':' + e.id).sort()).toEqual([
    'a:common',
    'a:next',
    'b:common',
  ])
  expect(calls).toContainEqual(['a', 'shared', 'next'])
  expect(calls.length).toBe(4)
})

test('workspace filters have access to members beyond the first page', async () => {
  const members = Array.from({ length: 105 }, (_, i) => ({ user_id: 'member-' + i }))
  const result = await loadAccounts('workspace', async (_, { offset, limit }) => ({
    data: { data: members.slice(offset, offset + limit), metadata: { total: members.length } },
  }))
  expect(result.data).toEqual(members)
})
