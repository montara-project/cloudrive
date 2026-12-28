import { expect, test } from 'bun:test'

import {
  externalSource,
  googleFileLink,
  originLabel,
  sharedDrives,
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
