import { expect, test } from 'bun:test'

import {
  categoryDay,
  sortEntries,
  filePage,
  selectRange,
  matchingEntries,
  displayEntries,
  visibleFilePaths,
  listBatchSize,
} from '../src/components/block/drive/drive-display'

const docs = [
  { name: 'Draft 10', type: 'file', size: 8, last_modified: '2026-10-03' },
  { name: 'Draft 2', type: 'file', size: 42, last_modified: '2026-10-02' },
  { name: 'Archive', type: 'folder' },
]
test('Drive sorting keeps folders first and preserves query order for other views', () => {
  for (const field of ['size', 'name', 'modified']) {
    const ascending = sortEntries(docs, { field, direction: 'asc' })
    const descending = sortEntries(docs, { field, direction: 'desc' })
    expect(ascending[0]).toBe(docs[2])
    expect(descending[0]).toBe(docs[2])
    expect(ascending[1].name).toBe(field === 'size' ? 'Draft 10' : 'Draft 2')
    expect(descending[1]).toBe(ascending[2])
  }
  expect(docs[0].name).toBe('Draft 10')
})

test('read paths retain shortcut IDs and visible order across filters and groups', () => {
  const entries = [
    { ...docs[0], name: 'Same.txt', id: 'shortcut', shortcut: true },
    { ...docs[1], name: 'Same.txt', id: 'direct' },
    { ...docs[2], id: 'folder' },
    { ...docs[1], name: 'Photo.jpg', id: 'photo' },
  ]
  const sorted = matchingEntries(entries, 'document', 'all', { field: 'size', direction: 'desc' })
  expect(visibleFilePaths([{ entries: sorted }], 'root.sub')).toEqual([
    'root.sub.direct',
    'root.sub.shortcut',
  ])
  expect(visibleFilePaths([{ entries: [entries[3]] }, { entries }], 'root').slice(0, 3)).toEqual([
    'root.photo',
    'root.shortcut',
    'root.direct',
  ])
})

test('page boundaries and range selection follow visible selectable rows', () => {
  expect(filePage(0, 2)).toEqual({ page: 0, start: 0, end: 0 })
  expect(filePage(17, 4)).toEqual({ page: 0, start: 0, end: 17 })
  expect(filePage(16, 1)).toEqual({ page: 0, start: 0, end: 16 })
  expect(filePage(60, 0)).toEqual({ page: 0, start: 0, end: 25 })
  expect(filePage(60, 1)).toEqual({ page: 1, start: 25, end: 50 })
  expect(filePage(60, 2)).toEqual({ page: 2, start: 50, end: 60 })
  expect(filePage(60, 9)).toEqual({ page: 2, start: 50, end: 60 })
  expect(filePage(3, 4)).toEqual({ page: 0, start: 0, end: 3 })
  const ids = ['a', 'b', 'c']
  const selected = selectRange(ids, 'c', 'a', new Set(['other', 'c']))
  expect([...selected]).toEqual(['other', 'c', 'a', 'b'])
  expect([...selectRange(ids, 'a', 'c', selected)]).toEqual(['other'])
  expect([...selectRange(ids, 'missing', 'b', new Set())]).toEqual(['b'])
  expect([...selectRange(ids, 'a', 'readonly', new Set())]).toEqual([])
})

test('backend batches are 25 only in the default view, otherwise 200', () => {
  const sort = { field: 'modified', direction: 'desc' }
  expect(listBatchSize(sort, 'all', 'all', 'none')).toBe(25)
  expect(listBatchSize({ field: 'name', direction: 'asc' }, 'all', 'all', 'none')).toBe(200)
  expect(listBatchSize({ field: 'modified', direction: 'asc' }, 'all', 'all', 'none')).toBe(200)
  expect(listBatchSize(sort, 'pdf', 'all', 'none')).toBe(200)
  expect(listBatchSize(sort, 'all', '7d', 'none')).toBe(200)
  expect(listBatchSize(sort, 'all', 'all', 'account')).toBe(200)
})

test('default view keeps backend order, other views still sort', () => {
  // Same millisecond: a browser resort falls back to the name and would
  // flip these, so the default view must not resort them at all.
  const entries = [
    {
      name: 'zebra.txt',
      type: 'file',
      size: 1,
      last_modified: '2026-01-01T00:00:00.001Z',
      id: 'z',
    },
    {
      name: 'apple.txt',
      type: 'file',
      size: 2,
      last_modified: '2026-01-01T00:00:00.001Z',
      id: 'a',
    },
  ]
  const sort = { field: 'modified', direction: 'desc' }
  expect(displayEntries(entries, 'all', 'all', sort, true)).toBe(entries)
  expect(displayEntries(entries, 'all', 'all', sort, false).map((e) => e.id)).toEqual(['a', 'z'])
})

test('gallery groups by local calendar day and keeps missing dates separate', () => {
  const today = new Date(2026, 11, 29, 0, 1)
  expect(categoryDay('2026-12-29T00:00:00', today)).toBe('Today')
  expect(categoryDay('2026-12-28T23:59:00', today)).toBe('Yesterday')
  expect(categoryDay('2026-12-27T18:00:00', today)).toBe('Dec 27, 2026')
  expect(categoryDay('0001-01-01T00:00:00Z', today)).toBe('Unknown date')
  expect(categoryDay('', today)).toBe('Unknown date')
})
