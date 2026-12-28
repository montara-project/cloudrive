import { expect, test } from 'bun:test'

import {
  sortEntries,
  matchingEntries,
  visibleFilePaths,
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
