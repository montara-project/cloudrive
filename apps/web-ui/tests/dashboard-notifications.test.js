import { expect, test } from 'bun:test'

import { workspaceNotices } from '../src/components/layout/notifications'

const at = '2026-12-30T07:00:00Z'
const account = {
  id: 'drive',
  label: 'Archive',
  providerName: 'Google Drive',
  status: 'active',
  updated_at: at,
  usage: { total_bytes: 100, used_bytes: 94, checked_at: at },
}

test('sign-in suppresses stale capacity and sync alerts for disconnected accounts', () => {
  const [notice, ...others] = workspaceNotices(
    [{ ...account, status: 'expired' }],
    [{ account_id: 'drive', status: 'failed' }],
    [],
    true
  )
  expect(others).toEqual([])
  expect(notice.title).toBe('Archive needs sign-in')
  expect(notice.search).toEqual({ status: 'expired' })
})

test('quota checks keep the same read ID until full and respect disabled alerts', () => {
  const quota = (used_bytes) =>
    workspaceNotices([{ ...account, usage: { ...account.usage, used_bytes } }], [], [], true)
  expect(quota(89)).toEqual([])
  expect(quota(90)[0].id).toBe(quota(96)[0].id)
  expect(quota(100)[0].id).not.toBe(quota(96)[0].id)
  expect(workspaceNotices([account], [], [], false)).toEqual([])
})

test('orders actionable events by time and skips unrelated accounts and unfinished transfers', () => {
  const events = workspaceNotices(
    [account],
    [
      { account_id: 'drive', status: 'warning', updated_at: '2026-12-30T08:00:00Z' },
      { account_id: 'other', status: 'failed' },
    ],
    [
      { id: 'queued', status: 'queued' },
      {
        id: 'done',
        status: 'completed',
        operation: 'copy',
        files_done: 1,
        destination: { name: 'Studio' },
        bytes_done: 1024,
        finished_at: '2026-12-30T09:00:00Z',
      },
    ],
    true
  )
  expect(events.map((item) => item.kind)).toEqual(['transfer', 'sync', 'capacity'])
  expect(events[0].detail).toBe('1 file copied to Studio · 1 KB')
  expect(events[1].search.account).toBe('drive')
})
