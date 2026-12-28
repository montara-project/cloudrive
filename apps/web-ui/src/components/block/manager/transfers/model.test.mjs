import { expect, test } from 'bun:test'

import {
  amounts,
  blocked,
  compareRows,
  folderRef,
  nodeKey,
  progress,
  shortTime,
  speedOptions,
  speedValue,
  summary,
} from './model'

const file = { id: '1', key: 'a', name: 'a', folder: false, size: 1 }
const draft = {
  operation: 'copy',
  source: 'A',
  items: [file],
  destination: { account: 'B', trail: [] },
}

test('a transfer needs items, room in the batch and another account', () => {
  expect(blocked(draft)).toBe('')
  expect(blocked({ ...draft, items: [] })).not.toBe('')
  expect(blocked({ ...draft, items: Array(201).fill(file) })).toContain('200')
  expect(blocked({ ...draft, destination: { account: '', trail: [] } })).not.toBe('')
  expect(blocked({ ...draft, destination: { account: 'A', trail: [] } })).not.toBe('')
})

test('an item that cannot be trashed blocks move but not copy', () => {
  const items = [{ ...file, move_blocked: 'move_unsupported' }]
  expect(blocked({ ...draft, items })).toBe('')
  expect(blocked({ ...draft, items, operation: 'move' })).toContain('cannot remove')
  const shared = [{ ...file, move_blocked: 'shared' }]
  expect(blocked({ ...draft, items: shared, operation: 'move' })).toBe('')
})

test('progress never claims completion before the job does', () => {
  const job = { status: 'running', bytes_total: 10, bytes_done: 10, files_total: 1, files_done: 0 }
  expect(progress(job)).toBe(99)
  expect(progress({ ...job, bytes_done: 5 })).toBe(50)
  expect(progress({ ...job, status: 'scanning' })).toBeNull()
  expect(progress({ ...job, bytes_total: 0, files_total: 0 })).toBeNull()
  expect(progress({ ...job, bytes_total: 0, files_total: 4, files_done: 1 })).toBe(25)
  expect(progress({ ...job, status: 'completed', bytes_total: 0 })).toBe(100)
})

test('each pane shows its own side of a comparison', () => {
  const entries = [
    { name: 'a', status: 'same', left: file, right: file },
    { name: 'b', status: 'left_only', left: { ...file, name: 'b' }, right: null },
  ]
  expect(compareRows(entries, 'left', false)).toHaveLength(2)
  expect(compareRows(entries, 'left', true).map((r) => r.node.name)).toEqual(['b'])
  expect(compareRows(entries, 'right', true)).toEqual([])
})

test('identity separates a file from a folder at the same S3 path', () => {
  expect(nodeKey({ id: '', key: 'a', folder: true })).not.toBe(
    nodeKey({ id: '', key: 'a', folder: false })
  )
  expect(folderRef({ account: 'A', trail: [] })).toEqual({ account_id: 'A', id: '', key: '' })
})

test('a limit set elsewhere stays visible in the speed list', () => {
  expect(speedOptions(65536).some((o) => o.value === '65536')).toBe(true)
  expect(speedValue('none')).toBeNull()
  expect(speedValue('1048576')).toBe(1048576)
})

test('a summary never reports a move of zero files or claims unfinished work', () => {
  const job = {
    operation: 'move',
    status: 'canceled',
    files_total: 0,
    folders_total: 0,
    unsupported: 1,
    skipped: 0,
  }
  expect(summary(job)).toBe('Move, no files to transfer')
  expect(summary({ ...job, unsupported: 0 })).toBe('Move, no files found')
  expect(summary({ ...job, status: 'scanning' })).toBe('Move, counting files')
  expect(summary({ ...job, files_total: 3 })).toBe('Move 3 files')
  expect(summary({ ...job, status: 'completed', files_total: 1, folders_total: 2 })).toBe(
    'Moved 1 file and 2 folders'
  )
  expect(summary({ ...job, operation: 'copy', status: 'completed', folders_total: 1 })).toBe(
    'Copied 1 folder'
  )
})

test('a short time names the year only when it is not this one', () => {
  const now = new Date('2026-12-28T12:00:00')
  expect(shortTime('2026-03-05T12:00:00', now)).not.toContain('2026')
  expect(shortTime('2025-03-05T12:00:00', now)).toContain('2025')
})

test('amounts show done of total only while they can differ', () => {
  const job = { files_total: 3, files_done: 1, bytes_total: 2048, bytes_done: 1024 }
  expect(amounts({ ...job, status: 'canceled' })).toEqual(['1 of 3 files', '1 KB of 2 KB'])
  expect(amounts({ ...job, status: 'completed' })).toEqual(['2 KB'])
  expect(amounts({ ...job, status: 'review' })).toEqual(['2 KB'])
  expect(amounts({ ...job, status: 'canceled', files_total: 0 })).toEqual([])
})
