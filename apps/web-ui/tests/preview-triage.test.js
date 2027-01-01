import { expect, test } from 'bun:test'

import { afterTrash, editing, triagePermissions } from '../src/components/block/drive/triage'
import { toggleRange } from '../src/components/block/pools/pool-batch'

const file = { type: 'file', account_id: 'a', id: 'photo', name: 'photo.jpg' }

test('preview shortcuts leave editing controls and inherited contenteditable alone', () => {
  for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT']) expect(editing({ tagName })).toBe(true)
  expect(editing({ tagName: 'SPAN', isContentEditable: true })).toBe(true)
  expect(editing({ tagName: 'BUTTON' })).toBe(false)
})

test('trash advances in the shortened list, falls back to previous, or closes', () => {
  expect(afterTrash(0, 4)).toBe(0)
  expect(afterTrash(2, 4)).toBe(2)
  expect(afterTrash(3, 4)).toBe(2)
  expect(afterTrash(0, 1)).toBe(-1)
})

test('preview and batch skip read-only, external and unsupported writes', () => {
  const files = [
    file,
    { ...file, read_only: true },
    { ...file, canWrite: false },
    { ...file, source: 'shared_drive' },
    { ...file, unlinked: true },
    { ...file, shortcut: true },
    { ...file, id: '' },
  ]
  for (const action of ['move', 'trash'])
    expect(files.filter((item) => triagePermissions(item, 'google')[action])).toEqual([file])
  expect(triagePermissions(file)).toEqual({ move: false, trash: false, collect: false })
  expect(triagePermissions(file, 'local')).toEqual({ move: true, trash: false, collect: true })
  expect(triagePermissions(files[1], 'google').collect).toBe(true)
})

test('shift click uses visible order, includes both endpoints and preserves other marks', () => {
  const ids = ['b:1', 'a:1', 'a:3', 'a:2', 'b:2']
  const initial = new Set(['b:1', 'a:2'])
  expect(toggleRange(ids, initial, 'a:1', 'a:2')).toEqual(new Set(ids.slice(0, 4)))
  expect(toggleRange(ids, initial, 'b:1', 'a:2', true)).toEqual(new Set(ids.slice(0, 4)))
  expect(toggleRange(ids, initial, 'b:2', 'gone')).toEqual(new Set([...initial, 'b:2']))
})
