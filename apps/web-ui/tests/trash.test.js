import { expect, test } from 'bun:test'

import { reclaimable } from '../src/components/block/drive/trash-display'
import { trashPage } from '../src/lib/api/queries/trash-page'

const start = (n) => Array.from({ length: n }, (_, i) => ({ account: `a${i}`, tokens: [''] }))

test('reads accounts in batches and continues each with its own token', async () => {
  const load = async (account, token) => ({
    data: [{ id: account + token }],
    metadata: { next_token: account === 'a0' && !token ? 'p2' : '' },
  })
  const first = await trashPage(start(10), load)
  expect(first.data).toHaveLength(8)
  expect(first.next.map((c) => c.account)).toEqual(['a8', 'a9', 'a0'])
  const second = await trashPage(first.next, load)
  expect(second.data.map((e) => e.id)).toEqual(['a8', 'a9', 'a0p2'])
  expect(second.next).toEqual([])
  expect(second.partial).toBe(false)
})

test('names a failed account, stops on a repeated token and throws when all fail', async () => {
  const load = async (account) => {
    if (account === 'a0') throw new Error('down')
    return { data: [], metadata: { next_token: 'same' } }
  }
  const page = await trashPage([start(1)[0], { account: 'a1', tokens: ['', 'same'] }], load)
  expect(page).toEqual({ data: [], partial: true, failed: ['a0'], next: [] })
  expect(trashPage(start(1), load)).rejects.toThrow('down')
})

test('sums files and says that folder contents are not counted', () => {
  const file = { type: 'file', size: 1024 }
  expect(reclaimable([file, file])).toBe('2 KB reclaimable')
  expect(reclaimable([file, { type: 'folder', size: 0 }])).toBe(
    '1 KB reclaimable plus folder contents'
  )
})
