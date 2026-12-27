import { expect, test } from 'bun:test'

import { sortEntries } from '../src/components/block/drive/drive-display'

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
