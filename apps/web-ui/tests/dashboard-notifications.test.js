import { expect, test } from 'bun:test'

import { liveNoticeIds, workspaceNotices } from '../src/components/layout/notifications'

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

const alert = (values) => ({
  account_id: 'drive',
  count: 1,
  reason: '',
  used_percent: null,
  at,
  id: `alert:${values.kind}:drive:${values.state}`,
  ...values,
})

test('server alerts replace the client checks and keep single sync problems', () => {
  const sync = [{ account_id: 'drive', status: 'failed', updated_at: at }]
  const kinds = (alerts, storage = true) =>
    workspaceNotices([account], sync, [], storage, alerts).map((item) => item.kind)
  expect(kinds([])).toEqual(['sync'])
  const capacity = alert({ kind: 'capacity', state: 'reserve', used_percent: 86.7 })
  const repeated = alert({ kind: 'sync', state: 'failed', reason: 'quota', count: 3 })
  expect(kinds([capacity, repeated])).toEqual(['capacity', 'sync'])
  expect(kinds([capacity, repeated], false)).toEqual(['sync'])
  const [full, scan] = workspaceNotices([account], sync, [], true, [capacity, repeated])
  expect(full.title).toBe('Archive reached its reserve')
  expect(full.detail).toStartWith('86% used.')
  expect(scan.title).toBe('Archive sync had 3 problems')
})

test('names failed uploads without an account and skips unknown accounts', () => {
  const upload = { kind: 'upload', state: 'failed', reason: 'no_capacity', count: 2 }
  const [notice, ...others] = workspaceNotices([account], [], [], true, [
    alert({ ...upload, account_id: null }),
    alert({ ...upload, account_id: 'gone' }),
  ])
  expect(others).toEqual([])
  expect(notice.title).toBe('2 smart uploads failed')
  expect(notice.detail).toBe('No connected account has enough free space.')
})

test('a solved quota problem can be reported again', () => {
  const live = alert({ kind: 'capacity', state: 'full' })
  expect(liveNoticeIds([live.id, 'alert:capacity:old:full', 'transfer:1'], [live])).toEqual([
    live.id,
    'transfer:1',
  ])
})
