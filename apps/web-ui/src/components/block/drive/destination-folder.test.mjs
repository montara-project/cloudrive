import { expect, test } from 'bun:test'

import { isDestinationFolder } from './destination-folder'

const folder = { account_id: 'a', type: 'folder', name: 'Team files' }

test('only writable folders in the selected account can become destinations', () => {
  expect(isDestinationFolder(folder, 'a')).toBe(true)
  expect(isDestinationFolder(folder, 'b')).toBe(false)
  for (const invalid of [
    { type: 'file' },
    { read_only: true },
    { unlinked: true },
    { shortcut: true },
  ]) {
    expect(isDestinationFolder({ ...folder, ...invalid }, 'a')).toBe(false)
  }
})

test('folder names must represent a single valid path segment', () => {
  for (const name of ['', ' ', '.', '..', 'a/b', 'a\\b']) {
    expect(isDestinationFolder({ ...folder, name }, 'a')).toBe(false)
  }
})
