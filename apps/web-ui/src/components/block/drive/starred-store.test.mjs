import { expect, test } from 'bun:test'

import { starredId, starredFolders } from './starred-store'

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
