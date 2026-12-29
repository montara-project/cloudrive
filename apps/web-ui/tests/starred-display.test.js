import { expect, test } from 'bun:test'

import { initialFilters } from '../src/components/block/drive/recent-display'
import {
  bookmark,
  setDeviceStar,
  starredItems,
} from '../src/components/block/drive/starred-display'
import { workspaceStars } from '../src/components/block/drive/starred-store'
import { loadStars } from '../src/lib/api/queries/starred'

const entry = (id, name, account_id = 'a', type = 'file') => ({
  id,
  name,
  account_id,
  type,
  prefix: 'Work/',
  last_modified: '2026-12-29T09:00:00',
  size: 12,
})

test('Google stars merge cursor pages, stop repeated tokens and retain successful accounts', async () => {
  const calls = []
  const result = await loadStars(
    'ws',
    ['a', 'b', 'c'],
    new AbortController().signal,
    async (ws, { account, view, token }) => {
      calls.push([ws, account, view, token])
      if (account === 'b') throw new Error('Unavailable')
      return {
        data: {
          data: [entry(account + token, 'same.pdf', account)],
          metadata: { next_token: account === 'a' ? 'next' : '' },
        },
      }
    }
  )
  expect(result.partial).toBe(true)
  expect(result.entries.map((f) => f.id).sort()).toEqual(['a', 'anext', 'c'])
  expect(calls.length).toBe(4)
  expect(calls).toContainEqual(['ws', 'a', 'starred', 'next'])
})

test('filtering respects account, folder and file identity before pagination', () => {
  const data = [
    entry('1', 'File.pdf'),
    entry('2', 'File.pdf', 'b'),
    entry('3', 'Plan', 'a', 'folder'),
  ].map((e) =>
    bookmark(
      e,
      new Map([
        ['a', 'Studio'],
        ['b', 'Marketing'],
      ])
    )
  )
  const now = new Date(2026, 11, 29, 14)
  const result = starredItems(data, { ...initialFilters, source: 'a', search: 'studio' }, now)
  expect(result.folders).toEqual([data[2]])
  expect(result.files).toEqual([data[0]])
  expect(starredItems(data, { ...initialFilters, type: 'pdf' }, now).files).toHaveLength(2)
})

test('device undo is idempotent and keeps a same-name folder in its own workspace', () => {
  const ws = 'undo-test'
  const store = workspaceStars(ws)
  const file = entry('1', 'Design')
  const folder = entry('2', 'Design', 'a', 'folder')
  setDeviceStar(ws, file, true)
  setDeviceStar(ws, folder, true)
  setDeviceStar(ws, file, false)
  expect(store.getSnapshot()).toEqual(['a/Work/Design/'])
  setDeviceStar(ws, file, true)
  setDeviceStar(ws, file, true)
  expect(store.getSnapshot()).toEqual(['a/Work/Design/', 'a/Work/Design'])
  expect(workspaceStars('other').getSnapshot()).toEqual([])
})
