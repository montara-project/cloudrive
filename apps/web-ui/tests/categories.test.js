import { expect, test } from 'bun:test'

import { fileCategory } from '../src/components/block/dashboard/file-category'
import { groupEntries } from '../src/components/block/drive/drive-group'
import types from './category-types.json'

test('category matrix shared with the drive API', () => {
  for (const { name, mime, category } of types)
    expect(fileCategory(name, mime), name + ' ' + mime).toBe(category)
})
test('Group by Type combines native slides and presentations', () => {
  const entries = [
    { name: 'deck.PptX' },
    { name: 'draft.pdf', content_type: 'application/vnd.google-apps.presentation' },
  ]
  expect(groupEntries(entries, 'type')).toEqual([{ label: 'Presentations', entries }])
})
