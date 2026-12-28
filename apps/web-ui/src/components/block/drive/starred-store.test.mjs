import { expect, test } from 'bun:test'

import {
  sidebarFolders,
  pinnedIds,
  workspaceStars,
  syncStars,
  starredId,
  starredFolders,
  updatedStars,
} from './starred-store'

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

test('folder shortcuts preserve account and path without confusing a same-name file', () => {
  const folder = starredId('one', 'Final #1', '/A & B', 'folder')
  const file = starredId('one', 'Final #1', '/A & B')
  const ids = [file, folder, 'two/Final #1/']
  expect(sidebarFolders(ids).items).toEqual([
    { id: 'one/A & B/Final #1/', name: 'Final #1', account: 'one', prefix: 'A & B/Final #1/' },
    { id: 'two/Final #1/', name: 'Final #1', account: 'two', prefix: 'Final #1/' },
  ])
  expect(starredFolders(ids)).toEqual([
    { account: 'one', prefix: 'A & B/' },
    { account: 'two', prefix: '' },
  ])
  expect(updatedStars(ids, { action: 'delete', account: 'one', key: 'A & B/Final #1' })).toEqual([
    folder,
    ids[2],
  ])
})

test('View all appears only after seven folders, regardless of file count', () => {
  const ids = ['a/file', ...Array.from({ length: 7 }, (_, i) => 'a/' + i + '/'), 'a/0/file']
  const first = sidebarFolders(ids)
  expect(first.items).toHaveLength(7)
  expect(first.hasMore).toBe(false)
  expect(sidebarFolders([...ids, 'a/8/'])).toEqual({ ...first, hasMore: true })
})

test('sidebar subscribers follow changes in their own workspace immediately', () => {
  const original = globalThis.window
  globalThis.window = Object.assign(new EventTarget(), {
    localStorage: { getItem: () => null, setItem: () => {} },
  })
  const drive = workspaceStars('dev')
  const sidebar = workspaceStars('dev')
  const prod = workspaceStars('prod')
  const updates = []
  const unsubscribe = sidebar.subscribe(() =>
    updates.push(sidebarFolders(sidebar.getSnapshot()).items.map((item) => item.prefix))
  )
  try {
    prod.toggle('a/private/')
    drive.toggle('a/docs/')
    drive.toggle('a/docs/')
    drive.toggle('a/docs/')
    syncStars('dev', { action: 'rename', account: 'a', key: 'docs', destination: 'new' })
    syncStars('dev', { action: 'move', account: 'a', key: 'new', destination: 'other' })
    syncStars('dev', { action: 'trash', account: 'a', key: 'other/new' })
    expect(updates).toEqual([['docs/'], [], ['docs/'], ['new/'], ['other/new/'], []])
    expect(sidebarFolders(prod.getSnapshot()).items.map((item) => item.name)).toEqual(['private'])
  } finally {
    unsubscribe()
    if (original === undefined) delete globalThis.window
    else globalThis.window = original
  }
})

test('Google folders and legacy pins coexist without changing local bookmarks', () => {
  const local = ['google/a/b/', 'other/x/']
  const folder = { account_id: 'google', name: 'b', prefix: 'a/', type: 'folder' }
  expect(
    pinnedIds(
      [folder, { ...folder, name: 'c' }, { ...folder, name: 'hidden', unlinked: true }],
      local
    )
  ).toEqual(['google/a/b/', 'google/a/c/', 'other/x/'])
  expect(local).toEqual(['google/a/b/', 'other/x/'])
})
test('read-only shortcuts never become writable pinned prefixes', () => {
  expect(
    pinnedIds(
      [{ account_id: 'g', type: 'folder', name: 'Alias', read_only: true, shortcut: true }],
      []
    )
  ).toEqual([])
})
