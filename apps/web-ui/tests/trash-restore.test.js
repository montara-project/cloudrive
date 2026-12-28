import { expect, test } from 'bun:test'

import { trashRestore } from '../src/components/block/drive/trash-restore'

const alias = {
  id: 'alias',
  name: 'Folder alias',
  provider_slug: 'google_drive',
  account_id: 'google',
  shortcut: true,
  read_only: true,
  targetId: 'target',
  read_path: 'alias.target',
}

test('Trash restores only the shortcut ID and keeps normal restore available', () => {
  const action = { action: 'restore', account: 'google', key: alias.name, id: 'alias' }
  expect(trashRestore(alias, 'google', true)).toEqual(action)
  expect(trashRestore({ ...alias, shortcut: false, read_only: false }, 'google', true)).toEqual(
    action
  )
})

test('Trash requires write permission, matching account and a linked, restorable entry', () => {
  expect(trashRestore(alias, 'google', false)).toBeUndefined()
  expect(trashRestore(alias, 'other', true)).toBeUndefined()
  for (const change of [
    { id: '' },
    { unlinked: true },
    { shortcut: false },
    { provider_slug: 's3' },
  ])
    expect(trashRestore({ ...alias, ...change }, 'google', true)).toBeUndefined()
})
