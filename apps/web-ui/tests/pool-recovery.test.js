import { expect, test } from 'bun:test'

import { PoolQueue } from '../src/components/block/pools/pool-queue'
import { matchFiles, PendingUploads } from '../src/components/block/pools/pool-queue-storage'

const file = (name, modified = 1, text = 'abcde') =>
  new File([text], name, { lastModified: modified })
const target = { wsId: 'w', poolId: 'p', folder: 'f', place: 'Pool' }
const answer = (state, extra) => ({
  id: 's',
  state,
  offset: 0,
  chunk_size: 2,
  failovers: 0,
  reason: '',
  ...extra,
})
const row = (id, extra) => ({
  ...target,
  id,
  userId: 'me',
  page: 'gone',
  idempotency_key: `key-${id}`,
  sessionId: `s-${id}`,
  fileName: `${id}.jpg`,
  fileSize: 5,
  fileLastModified: 1,
  offset: 2,
  state: 'active',
  savedAt: Date.now(),
  ...extra,
})

function memory(initial = []) {
  const rows = new Map(initial.map((item) => [item.id, item]))
  const writes = []
  return {
    rows,
    writes,
    all: async () => structuredClone([...rows.values()]),
    write: async (put, remove) => {
      writes.push([put.map((item) => item.id), remove])
      // Fails on anything IndexedDB could not store.
      for (const item of structuredClone(put)) rows.set(item.id, item)
      for (const id of remove) rows.delete(id)
    },
  }
}
const store = (rows, userId = 'me', live = ['this']) =>
  new PendingUploads(
    userId,
    rows,
    () => 'this',
    async () => new Set(live)
  )

test('unfinished uploads are stored without file data and dropped once they end', async () => {
  const rows = memory()
  const saved = store(rows)
  const job = {
    ...target,
    id: 'a',
    key: 'k',
    modified: 7,
    file: file('a.jpg', 7),
    state: 'active',
    upload: answer('uploading', { offset: 2 }),
  }
  saved.sync([job, { ...job, id: 'b', state: 'failed', upload: undefined }])
  saved.sync([job])
  await Bun.sleep(1)
  expect(rows.writes).toEqual([[['a'], []]])
  expect(rows.rows.get('a')).toEqual({
    ...target,
    id: 'a',
    userId: 'me',
    page: 'this',
    idempotency_key: 'k',
    sessionId: 's',
    fileName: 'a.jpg',
    fileSize: 5,
    fileLastModified: 7,
    offset: 2,
    state: 'active',
    savedAt: expect.any(Number),
  })
  saved.sync([{ ...job, state: 'completed' }])
  await Bun.sleep(1)
  expect(rows.rows.size).toBe(0)
})

test('only this user, lost pages and the last week are offered, and refused storage is harmless', async () => {
  const rows = memory([
    row('mine'),
    row('other', { userId: 'you' }),
    row('running', { page: 'tab' }),
    row('old', { savedAt: 0 }),
  ])
  const lost = await store(rows, 'me', ['this', 'tab']).load()
  expect(lost.map((item) => item.id)).toEqual(['mine'])
  await Bun.sleep(1)
  expect([...rows.rows.keys()]).toEqual(['mine', 'other', 'running'])
  const refuse = async () => {
    throw new Error('denied')
  }
  const broken = store({ all: refuse, write: refuse })
  expect(await broken.load()).toEqual([])
  broken.remove([row('mine')])
  await Bun.sleep(1)
})

test('files match by metadata, and by name and size only when there is one candidate', () => {
  const match = (rows, files) => {
    const { found, unmatched } = matchFiles(rows, files)
    return [found.map(({ row, file }) => [row.id, file.lastModified]), unmatched]
  }
  const twin = (id, modified) => row(id, { fileName: 'x.jpg', fileLastModified: modified })
  expect(match([row('a')], [file('a.jpg'), file('z.jpg')])).toEqual([[['a', 1]], 1])
  expect(match([row('a')], [file('a.jpg', 1, 'other size')])).toEqual([[], 1])
  expect(match([row('a')], [file('a.jpg', 9)])).toEqual([[['a', 9]], 0])
  // The file of one twin must not be taken for the other.
  expect(match([twin('a', 1), twin('b', 2)], [file('x.jpg', 2)])).toEqual([[['b', 2]], 0])
  expect(match([twin('a', 1), twin('b', 2)], [file('x.jpg', 9)])).toEqual([[], 1])
  expect(match([twin('a', 1)], [file('x.jpg', 8), file('x.jpg', 9)])).toEqual([[], 2])
  // One file that was going to two folders continues in both.
  expect(match([twin('a', 1), twin('b', 1)], [file('x.jpg', 1)])[0]).toHaveLength(2)
})

function restore(answers) {
  const log = []
  let jobs
  const api = {}
  for (const name of ['create', 'status', 'chunk', 'cancel'])
    api[name] = async (first, offset) => {
      log.push([name, first.idempotency_key ?? first, ...(name === 'chunk' ? [offset] : [])])
      return answers[name].shift()
    }
  const queue = new PoolQueue(
    () => api,
    (next) => (jobs = next),
    () => {},
    async () => {}
  )
  return { queue, log, jobs: () => jobs }
}

test('a restored upload continues at the server offset with its own session', async () => {
  const { queue, log, jobs } = restore({
    status: [answer('uploading', { id: 's-a', offset: 4 })],
    chunk: [answer('completed', { offset: 5 })],
  })
  await queue.restore([{ row: row('a'), file: file('a.jpg') }])
  expect(log).toEqual([
    ['status', 's-a'],
    ['chunk', 's-a', 4],
  ])
  expect(jobs()[0]).toMatchObject({ ...target, id: 'a', key: 'key-a', state: 'completed' })
})

test('without a session id the saved key finds the session', async () => {
  const { queue, log } = restore({ create: [answer('completed')] })
  await queue.restore([{ row: row('a', { sessionId: undefined }), file: file('a.jpg') }])
  expect(log).toEqual([['create', 'key-a']])
})

test('a changed file closes the old session and starts over with a new key', async () => {
  const { queue, log, jobs } = restore({
    cancel: [answer('canceled')],
    create: [answer('completed')],
  })
  await queue.restore([{ row: row('a'), file: file('a.jpg', 9) }])
  expect(log[0]).toEqual(['cancel', 's-a'])
  expect(log[1][0]).toBe('create')
  expect(log[1][1]).not.toBe('key-a')
  expect(log).toHaveLength(2)
  expect(jobs()[0]).toMatchObject({ state: 'completed', modified: 9 })
})

test('a session that expired meanwhile starts over, an uncertain one does not', async () => {
  const expired = restore({
    status: [answer('failed', { reason: 'expired' })],
    create: [answer('completed')],
  })
  await expired.queue.restore([{ row: row('a'), file: file('a.jpg') }])
  expect(expired.jobs()[0].state).toBe('completed')
  const uncertain = restore({ status: [answer('failed', { reason: 'unconfirmed' })] })
  await uncertain.queue.restore([{ row: row('a'), file: file('a.jpg') }])
  expect(uncertain.jobs()[0]).toMatchObject({ state: 'failed', reason: 'unconfirmed' })
  expect(uncertain.log).toHaveLength(1)
})

test('clearing closes known sessions only', async () => {
  const { queue, log } = restore({ cancel: [answer('canceled')] })
  await queue.discard([row('a'), row('b', { sessionId: undefined })])
  expect(log).toEqual([['cancel', 's-a']])
})
