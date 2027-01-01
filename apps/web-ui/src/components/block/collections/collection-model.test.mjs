import { expect, test } from 'bun:test'

import {
  filterCollectionItems,
  filterCollections,
  formatCollectionDate,
  isValidCollectionDate,
} from './collection-model'

const collections = [
  {
    id: 'c2',
    name: 'Zebra',
    item_count: 5,
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-10T00:00:00Z',
  },
  {
    id: 'c1',
    name: 'Alpha',
    item_count: 2,
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-20T00:00:00Z',
  },
  {
    id: 'c3',
    name: 'Alpha',
    item_count: 2,
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-20T00:00:00Z',
  },
]

const items = [
  {
    id: 'i2',
    account_id: 'a2',
    account_name: 'Work Drive',
    provider_slug: 'google_drive',
    file_id: 'f2',
    key: 'docs/report.pdf',
    name: 'Report.pdf',
    mime_type: 'application/pdf',
    size_bytes: 512,
    is_folder: false,
    created_at: '2026-12-15T10:00:00Z',
  },
  {
    id: 'i1',
    account_id: 'a1',
    account_name: 'Personal',
    provider_slug: 'dropbox',
    file_id: '',
    key: 'photos',
    name: 'Photos',
    mime_type: '',
    size_bytes: null,
    is_folder: true,
    created_at: '2026-12-20T10:00:00Z',
  },
  {
    id: 'i3',
    account_id: 'a1',
    account_name: 'Personal',
    provider_slug: 'dropbox',
    file_id: '',
    key: 'notes.txt',
    name: 'Notes.txt',
    mime_type: 'text/plain',
    size_bytes: 128,
    is_folder: false,
    created_at: '2026-12-10T10:00:00Z',
  },
]

test('filterCollections trims search and sorts deterministically', () => {
  expect(filterCollections(collections, '  alp ', 'name', true).map((c) => c.id)).toEqual([
    'c1',
    'c3',
  ])
  expect(filterCollections(collections, '', 'updated', false).map((c) => c.id)).toEqual([
    'c1',
    'c3',
    'c2',
  ])
  expect(filterCollections(collections, '', 'items', false).map((c) => c.id)).toEqual([
    'c2',
    'c1',
    'c3',
  ])
  expect(filterCollections(collections, '', 'items', true).map((c) => c.id)).toEqual([
    'c1',
    'c3',
    'c2',
  ])
})

test('filterCollectionItems filters by search and account and sorts folders cleanly', () => {
  expect(
    filterCollectionItems(items, { search: '', account: 'a1', sort: 'name', asc: true }).map(
      (i) => i.id
    )
  ).toEqual(['i3', 'i1'])
  expect(
    filterCollectionItems(items, { search: 'rep', account: '', sort: 'added', asc: false }).map(
      (i) => i.id
    )
  ).toEqual(['i2'])
  expect(
    filterCollectionItems(items, { search: '', account: '', sort: 'size', asc: false }).map(
      (i) => i.id
    )
  ).toEqual(['i2', 'i3', 'i1'])
  expect(
    filterCollectionItems(items, { search: '', account: '', sort: 'size', asc: true }).map(
      (i) => i.id
    )
  ).toEqual(['i1', 'i3', 'i2'])
})

test('formatCollectionDate returns relative or formatted dates and plain hyphen for invalid values', () => {
  const now = Date.parse('2026-12-30T12:00:00Z')
  expect(formatCollectionDate('2026-12-30T11:59:30Z', now)).toBe('just now')
  expect(formatCollectionDate('2026-12-30T11:45:00Z', now)).toBe('15 min ago')
  expect(formatCollectionDate('2026-12-30T09:00:00Z', now)).toBe('3 h ago')
  expect(formatCollectionDate('2026-12-30T12:02:00Z', now)).toBe('just now')
  expect(formatCollectionDate('2026-12-31T12:00:00Z', now)).toBe('Dec 31, 2026')
  expect(formatCollectionDate('2026-12-10T12:00:00Z', now)).toBe('Dec 10, 2026')
  expect(formatCollectionDate('0001-01-01T00:00:00Z', now)).toBe('-')
  expect(formatCollectionDate('', now)).toBe('-')
  expect(formatCollectionDate('not-a-date', now)).toBe('-')
  expect(isValidCollectionDate('2026-12-10T12:00:00Z')).toBe(true)
  expect(isValidCollectionDate('0001-01-01T00:00:00Z')).toBe(false)
})
