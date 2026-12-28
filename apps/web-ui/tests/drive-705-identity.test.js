import { expect, test } from 'bun:test'

import { entryKey } from '../src/lib/api/services/types/s3'

test('Google selection distinguishes duplicate names and the same ID in two accounts', () => {
  const file = {
    account_id: 'first',
    provider_slug: 'google_drive',
    id: 'original',
    type: 'file',
    name: 'same.txt',
    prefix: 'same/',
  }
  const copy = { ...file, id: 'copy' }
  const other = { ...file, account_id: 'second' }
  for (const selected of [file, copy, other]) {
    const key = entryKey(selected)
    const refreshed = [other, copy, file].map((entry) => ({ ...entry, name: 'renamed.txt' }))
    expect(refreshed.filter((entry) => entryKey(entry) === key)).toEqual([
      { ...selected, name: 'renamed.txt' },
    ])
  }
})
