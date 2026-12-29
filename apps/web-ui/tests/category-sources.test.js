import { expect, test } from 'bun:test'

import {
  externalSource,
  googleFileLink,
  originLabel,
  sharedDrives,
  sourceStats,
} from '../src/lib/category-sources'

test('source controls read-only mode independently of the path flags', () => {
  for (const source of ['shared_drive', 'shared_with_me', 'unlinked']) {
    const file = { source, id: 'a&next=https://example.test/# +?', provider_slug: 'google_drive' }
    expect(externalSource(file)).toBe(source)
    const link = new URL(googleFileLink(file))
    expect(link.origin + link.pathname).toBe('https://drive.google.com/open')
    expect([...link.searchParams]).toEqual([['id', file.id]])
    expect(googleFileLink({ ...file, id: '' })).toBeUndefined()
    expect(googleFileLink({ ...file, provider_slug: 'local' })).toBeUndefined()
  }
  for (const source of ['my_drive', undefined]) {
    expect(externalSource({ source })).toBeUndefined()
    expect(googleFileLink({ source, id: 'id', provider_slug: 'google_drive' })).toBeUndefined()
  }
})

test('shared drives use membership and ID, not name, file count or individual shares', () => {
  const drive = { source: 'shared_drive', drive_id: '1', drive_name: 'Finance', files: 0 }
  expect([
    ...sharedDrives([
      drive,
      { ...drive, account_id: 'b' },
      { ...drive, drive_id: '2' },
      { ...drive, source: 'shared_with_me', drive_id: '3' },
    ]),
  ]).toEqual([
    ['1', 'Finance · 1'],
    ['2', 'Finance · 2'],
  ])
  expect(originLabel({ ...drive, source: 'shared_with_me' })).toBe('Shared with me')
  expect(originLabel({ ...drive, drive_name: '' })).toBe('Shared Drive · 1')
})

test('source progress counts distinct drives and uses the oldest complete scan in scope', () => {
  const scan = {
    source: 'shared_drive',
    drive_id: 'A',
    account_id: 'user1',
    indexed: true,
    updated_at: '2026-12-29T10:05:00Z',
  }
  const sources = [
    scan,
    { ...scan, account_id: 'user2', updated_at: '2026-12-29T10:00:00Z' },
    { ...scan, drive_id: 'B', indexing: true },
    { ...scan, source: 'my_drive', drive_id: undefined },
  ]
  expect(sourceStats('shared_drive', sources)).toEqual({ count: 2 })
  expect(sourceStats('shared_drive', sources, 'A')).toEqual({
    count: 1,
    indexedAt: '2026-12-29T10:00:00.000Z',
  })
  expect(sourceStats('my_drive', sources).count).toBe(1)
  expect(sourceStats('unlinked', sources).indexedAt).toBeUndefined()
})
