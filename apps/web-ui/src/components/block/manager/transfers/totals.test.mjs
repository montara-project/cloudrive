import { expect, test } from 'bun:test'

import {
  destinationSpace,
  freedNote,
  projectedUsage,
  remaining,
  selectable,
  shownSelection,
  totals,
  unknownSpace,
} from './totals'

const row = (id, x = {}) => ({
  node: { id, key: id, name: id, folder: false, size: 1024, unsupported: '', ...x },
})
const account = {
  account_id: 'A',
  available_bytes: 5000,
  measured_at: '2026-12-02T00:00:00Z',
  failure: '',
  quota_kind: 'personal',
  quota_group: 'q',
}

test('select all takes usable rows and stops at one batch', () => {
  const rows = [
    row('x', { unsupported: 'native_file' }),
    ...Array.from({ length: 205 }, (_, i) => row(`${i}`)),
  ]
  const picked = selectable(rows)
  expect(picked).toHaveLength(200)
  expect(picked[0].id).toBe('0')
  expect(selectable([])).toEqual([])
})

test('a selection keeps only rows on screen, with their current details', () => {
  const picked = ['gone', 'grown', 'blocked'].map((id) => row(id).node)
  const rows = [row('grown', { size: 9 }), row('blocked', { unsupported: 'shortcut' }), row('new')]
  expect(shownSelection(rows, picked)).toEqual([rows[0].node])
  // A folder and a file at the same path are different picks.
  expect(shownSelection([row('grown', { folder: true })], picked)).toEqual([])
})

test('totals never count a folder or an unknown size as zero', () => {
  const file = { folder: false, size: 1024 }
  expect(totals([file, file])).toEqual({ bytes: 2048, exact: true, text: '2 KB' })
  expect(totals([{ folder: false, size: 0 }])).toMatchObject({ exact: true, text: '0 B' })
  const mixed = totals([file, { folder: true, size: null }, { folder: false, size: null }])
  expect(mixed).toMatchObject({ bytes: 1024, exact: false })
  expect(mixed.text).toBe('1 KB + 1 file of unknown size + 1 folder not sized yet')
  expect(totals([{ folder: true, size: null }]).text).toBe('1 folder not sized yet')
})

test('the newest known space wins and unknown stays unknown', () => {
  const older = { bytes: 10, at: '2026-12-01T00:00:00Z' }
  const newer = { bytes: 10, at: '2026-12-03T00:00:00Z' }
  expect(destinationSpace(account, older).bytes).toBe(5000)
  expect(destinationSpace(account, newer).bytes).toBe(10)
  expect(destinationSpace(account, { ...newer, bytes: null }).bytes).toBe(5000)
  expect(destinationSpace({ ...account, available_bytes: 0 }).bytes).toBe(0)
  expect(destinationSpace({ ...account, available_bytes: null })).toBeUndefined()
  expect(destinationSpace()).toBeUndefined()
})

test('every unknown gets its reason', () => {
  const none = { ...account, available_bytes: null }
  expect(unknownSpace({ ...none, quota_kind: 'none' })).toContain('does not report a limit')
  expect(unknownSpace({ ...none, quota_kind: 'unlimited' })).toContain('no storage limit')
  expect(unknownSpace({ ...none, measured_at: null })).toContain('not been measured')
  expect(unknownSpace({ ...none, failure: 'denied' })).toContain('Reconnect')
  expect(unknownSpace()).not.toBe('')
})

test('the estimate states a shortage and what is not counted', () => {
  expect(remaining(3072, 1024, true)).toBe('About 2 KB')
  expect(remaining(3072, 1024, false)).toBe('At most 2 KB')
  expect(remaining(1024, 1024, true)).toBe('About 0 B')
  expect(remaining(1024, 3072, false)).toBe('Not enough space: 2 KB short')
})

test('a move explains why no space is freed yet', () => {
  expect(freedNote(true, true)).toContain('Trash')
  expect(freedNote(true, false)).toContain('older versions')
  expect(freedNote(false, true)).toContain('originals stay')
})

test('usage after copy and after retained originals are removed', () => {
  const from = { ...account, used_bytes: 80, total_bytes: 100 }
  const to = { ...from, quota_group: 'b', used_bytes: 40 }
  expect(projectedUsage(from, to, 20, false)).toEqual({ source: [80, 80], destination: [40, 60] })
  expect(projectedUsage(from, to, 20, true)).toEqual({ source: [80, 60], destination: [40, 60] })
  expect(projectedUsage(from, to, 90, true)).toEqual({ source: [80, 0], destination: [40, 130] })
  for (const extra of [
    { quota_group: 'q' },
    { quota_kind: 'organization' },
    { quota_kind: 'unverified' },
    { total_bytes: null },
    { used_bytes: null },
    { partial: true },
  ])
    expect(projectedUsage(from, { ...to, ...extra }, 20, true)).toBeUndefined()
  expect(projectedUsage(undefined, to, 20, true)).toBeUndefined()
})
