import { expect, test } from 'bun:test'
import { subDays } from 'date-fns'

import { groupEntries } from '../src/components/block/drive/drive-group'
import { entryKey } from '../src/lib/api/services/types/s3'

const now = new Date(2026, 11, 27, 12)
const folder = {
  id: '',
  type: 'folder',
  name: 'docs',
  account_id: 'a',
  account_name: 'First',
  provider_slug: 'local',
}
const second = { ...folder, account_id: 'b', account_name: 'Second', provider_slug: 'smb' }
const files = [0, 1, 6, 7, 29, 30].map((days) => ({
  ...folder,
  type: 'file',
  name: days + '.pdf',
  last_modified: subDays(now, days).toISOString(),
}))
const rows = [...files, folder, second]
test('stable identity in folders, across account roots and after sorting', () => {
  const keys = rows.map((e) => entryKey(e))
  expect(new Set(keys).size).toBe(rows.length)
  expect(rows.toReversed().map((e) => entryKey(e))).toEqual(keys.toReversed())
  expect(entryKey(folder, 'x/')).not.toBe(entryKey(folder, 'y/'))
  expect(entryKey({ ...folder, prefix: 'x/' })).toBe(entryKey(folder, 'x/'))
  expect(entryKey({ ...folder, id: '42' })).not.toBe(entryKey({ ...second, id: '42' }))
})
test('ungrouped includes the empty listing', () => {
  for (const entries of [rows, []])
    expect(groupEntries(entries, 'none')).toEqual([{ label: '', entries }])
})
test('group by account and provider preserves order', () => {
  for (const [mode, a, b] of [
    ['account', 'First', 'Second'],
    ['provider', 'local', 'smb'],
  ]) {
    expect(groupEntries(rows, mode)).toEqual([
      { label: a, entries: [...files, folder] },
      { label: b, entries: [second] },
    ])
  }
})
test('group by file category and folder', () => {
  expect(groupEntries(rows, 'type')).toEqual([
    { label: 'Folders', entries: [folder, second] },
    { label: 'PDF', entries: files },
  ])
})
test('date groups use calendar days including today at the 7 and 30 day boundaries', () => {
  expect(groupEntries(rows, 'date', now)).toEqual([
    { label: 'Folders', entries: [folder, second] },
    { label: 'Today', entries: files.slice(0, 1) },
    { label: 'Last 7 days', entries: files.slice(1, 3) },
    { label: 'Last 30 days', entries: files.slice(3, 5) },
    { label: 'Older', entries: files.slice(5) },
  ])
})
