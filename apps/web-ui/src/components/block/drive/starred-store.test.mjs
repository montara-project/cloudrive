import { expect, test } from 'bun:test'

import { starredId, starredFolders, updatedStars } from './starred-store'

test('same file ID in My Drive and Starred, including nested folders', () => {
  const id = starredId('acct', 'x.txt', '/A/B')
  const [folder] = starredFolders([id, starredId('acct', 'y.txt', 'A/B/')])
  expect(folder).toEqual({ account: 'acct', prefix: 'A/B/' })
  expect(starredId(folder.account, 'x.txt', folder.prefix)).toBe(id)
  expect(starredId('acct', 'x.txt', 'B/')).not.toBe(id)
  expect(starredId('other', 'x.txt', 'A/B/')).not.toBe(id)
})
test('root bookmarks retain their original IDs and group by account', () => {
  expect(starredId('acct', 'a')).toBe('acct/a')
  expect(starredFolders(['acct/a', 'acct/b', 'other/a'])).toEqual([
    { account: 'acct', prefix: '' },
    { account: 'other', prefix: '' },
  ])
})

test('rename and move preserve bookmarks across folders and accounts', () => {
  const ids = ['a/docs/x', 'a/docs2/x', 'b/docs/x']
  const renamed = updatedStars(ids, {
    action: 'rename',
    account: 'a',
    key: 'docs',
    destination: 'new',
  })
  expect(renamed).toEqual(['a/new/x', 'a/docs2/x', 'b/docs/x'])
  const moved = updatedStars(renamed, {
    action: 'move',
    account: 'a',
    key: 'new/x',
    destination: '',
  })
  expect(moved).toEqual(['a/x', 'a/docs2/x', 'b/docs/x'])
  expect(
    updatedStars(moved, { action: 'move', account: 'a', key: 'x', destination: 'docs' })
  ).toEqual(ids)
})

test('trash removes descendants while deleting an S3 object leaves its prefix', () => {
  const ids = ['a/docs', 'a/docs/x', 'a/docs2/x']
  const base = { account: 'a', key: 'docs' }
  expect(updatedStars(ids, { ...base, action: 'trash' })).toEqual(['a/docs2/x'])
  expect(updatedStars(ids, { ...base, action: 'delete' })).toEqual(['a/docs/x', 'a/docs2/x'])
})
