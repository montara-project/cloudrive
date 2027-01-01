import { expect, test } from 'bun:test'

import { itemHref } from '../src/components/block/collections/item-href'
import { CollectionNameSchema } from '../src/lib/api/dtos/collection'
import { driveItem, poolItem } from '../src/lib/api/models/collection'

const entry = { account_id: 'a1', id: '', name: 'x.pdf', type: 'file', size: 5 }
const pool = { id: 'g1', name: 'f', mime_type: 'text/plain', size_bytes: null, is_folder: false }

test('items keep the path of the file and the size of files only', () => {
  expect(driveItem(entry, 'docs/')).toMatchObject({ key: 'docs/x.pdf', size_bytes: 5 })
  expect(driveItem({ ...entry, type: 'folder' }, '')).toMatchObject({
    key: 'x.pdf',
    size_bytes: null,
    is_folder: true,
  })
})

test('a pool file opens through its owner only if the owner is connected', () => {
  const account = (owner, account_ids) =>
    poolItem({ ...pool, owner: owner && { account_id: owner }, account_ids })?.account_id
  expect(account('b', ['a', 'b'])).toBe('b')
  expect(account('c', ['a', 'b'])).toBe('a')
  expect(account(null, ['a'])).toBe('a')
  expect(account('c', [])).toBeUndefined()
})

test('links lead to the Google item or to the folder of the file', () => {
  const href = (item) =>
    new URL(
      itemHref({ ...driveItem(entry, 'my docs/'), provider_slug: 'local', ...item }, 'o', 'w'),
      'http://x'
    ).searchParams
  expect(href({}).get('prefix')).toBe('my docs/')
  expect(href({ key: 'x.pdf' }).get('prefix')).toBe('')
  expect(href({ key: 'a/b', is_folder: true }).get('prefix')).toBe('a/b/')
  expect(href({ provider_slug: 'google_drive', file_id: 'g1' }).get('googlePath')).toBe('g1')
})

test('collection names are trimmed and limited', () => {
  expect(CollectionNameSchema.safeParse({ name: '  ' }).success).toBe(false)
  expect(CollectionNameSchema.safeParse({ name: 'a'.repeat(101) }).success).toBe(false)
  expect(CollectionNameSchema.parse({ name: ' Tax ' })).toEqual({ name: 'Tax' })
})
