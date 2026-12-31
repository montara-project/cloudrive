import { expect, test } from 'bun:test'

import { PoolQueue } from '../src/components/block/pools/pool-queue'
import { matchFiles, PendingUploads } from '../src/components/block/pools/pool-queue-storage'
import { fingerprint } from '../src/components/block/pools/pool-transfer'

const file = (name, modified = 1, text = 'abcde') =>
  new File([text], name, { lastModified: modified })
const print = await fingerprint(file('any'))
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
  fingerprint: print,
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
    fingerprint: print,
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
    fingerprint: print,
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
  const { rows: lost } = await store(rows, 'me', ['this', 'tab']).load()
  expect(lost.map((item) => item.id)).toEqual(['mine'])
  await Bun.sleep(1)
  expect([...rows.rows.keys()]).toEqual(['mine', 'other', 'running'])
  const refuse = async () => {
    throw new Error('denied')
  }
  const broken = store({ all: refuse, write: refuse })
  expect(await broken.load()).toEqual({ rows: [], canceling: [] })
  broken.remove([row('mine')])
  await Bun.sleep(1)
})

const match = async (rows, files) => {
  const { found, unmatched } = await matchFiles(rows, files)
  return [found.map(({ row, file }) => [row.id, file]), unmatched]
}
const twin = (id, fingerprint) => row(id, { fileName: 'x.jpg', fingerprint })

test('files match by content, and by name and size only when nothing else could fit', async () => {
  const mine = file('a.jpg')
  expect(await match([row('a')], [mine, file('z.jpg')])).toEqual([[['a', mine]], 1])
  expect(await match([row('a')], [file('a.jpg', 1, 'other size')])).toEqual([[], 1])
  // Phones change the modified time. A file that never started has no fingerprint.
  const later = file('a.jpg', 9)
  expect(await match([row('a')], [later])).toEqual([[['a', later]], 0])
  expect(await match([row('a', { fingerprint: undefined })], [mine])).toEqual([[['a', mine]], 0])
})

test('files that agree in name, size and time go to the upload with their content', async () => {
  const other = file('x.jpg', 1, 'fghij')
  const mine = file('x.jpg')
  const rows = [twin('a', print), twin('b', await fingerprint(other))]
  expect(await match(rows, [other, mine])).toEqual([
    [
      ['a', mine],
      ['b', other],
    ],
    0,
  ])
  // The file of the first upload is not sent to the folder of the second.
  expect(await match(rows, [mine])).toEqual([[['a', mine]], 0])
  expect(await match([twin('a', print), twin('b')], [mine, other])).toEqual([[['a', mine]], 1])
})

test('one file never goes to two saved destinations unless both had its content', async () => {
  const one = file('x.jpg', 1, 'fghij')
  for (const prints of [
    [undefined, undefined],
    [print, undefined],
    [print, print],
  ])
    expect(await match([twin('a', prints[0]), twin('b', prints[1])], [one])).toEqual([[], 1])
  expect(await match([twin('a')], [one, file('x.jpg')])).toEqual([[], 2])
  const same = file('x.jpg')
  expect(await match([twin('a', print), twin('b', print)], [same])).toEqual([
    [
      ['a', same],
      ['b', same],
    ],
    0,
  ])
})

test('a single changed byte anywhere starts over instead of continuing the session', async () => {
  const large = (at, size = 4 << 20) => {
    const bytes = new Uint8Array(size)
    if (at !== undefined) bytes[at] = 1
    return new File([bytes], 'a.jpg', { lastModified: 1 })
  }
  const original = await fingerprint(large())
  expect(await fingerprint(large())).toBe(original)
  const saved = row('a', { fileSize: 4 << 20, fingerprint: original })
  for (const at of [300_000, 3_000_000]) {
    const changed = large(at)
    expect(await fingerprint(changed)).not.toBe(original)
    const { queue, log } = restore({
      cancel: [answer('canceled')],
      create: [answer('completed')],
    })
    await queue.restore((await matchFiles([saved], [changed])).found)
    expect(log.map(([name]) => name)).toEqual(['cancel', 'create'])
    expect(log[1][1]).not.toBe('key-a')
  }
  // Also beyond the first slice.
  const size = 9 << 20
  const prints = await Promise.all(
    [undefined, 5 << 20, size - 1].map((at) => fingerprint(large(at, size)))
  )
  expect(new Set(prints).size).toBe(3)
})

test('the fingerprint is stored while the upload runs and does not delay it', async () => {
  let finish
  let jobs
  const queue = new PoolQueue(
    () => ({
      create: () => new Promise((resolve) => (finish = resolve)),
    }),
    (next) => (jobs = next),
    () => {}
  )
  const all = queue.add([file('a.jpg')], target)
  await Bun.sleep(200)
  expect(jobs[0]).toMatchObject({ state: 'active', fingerprint: print })
  finish(answer('completed'))
  await all
})

test('canceling while a restored file is read closes its session', async () => {
  const { queue, log, jobs } = restore({ cancel: [answer('canceled')] })
  let read
  const slow = file('a.jpg')
  slow.slice = () => ({ arrayBuffer: () => new Promise((_, reject) => (read = reject)) })
  const all = queue.restore([{ row: row('a'), file: slow }])
  await Bun.sleep(5)
  queue.cancel('a')
  read(new Error('stopped'))
  await all
  expect(log).toEqual([['cancel', 's-a']])
  expect(jobs()[0].state).toBe('canceled')
})

function restore(answers) {
  const log = []
  let jobs
  const api = {}
  for (const name of ['create', 'status', 'chunk', 'cancel'])
    api[name] = async (first, offset) => {
      log.push([name, first.idempotency_key ?? first, ...(name === 'chunk' ? [offset] : [])])
      const next = answers[name].shift()
      if (next?.isAxiosError) throw next
      return next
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

test('other or unknown content never continues a session, whatever its state', async () => {
  for (const [fingerprint, state] of [
    ['other', 'canceled'],
    ['other', 'completed'],
    [undefined, 'canceled'],
  ]) {
    const { queue, log, jobs } = restore({
      cancel: [answer(state)],
      create: [answer('completed')],
    })
    await queue.restore([{ row: row('a', { fingerprint }), file: file('a.jpg') }])
    expect(log.map(([name]) => name)).toEqual(['cancel', 'create'])
    expect(log[1][1]).not.toBe('key-a')
    expect(jobs()[0].state).toBe('completed')
  }
  // Without a session only the key is new.
  const { queue, log } = restore({ create: [answer('completed')] })
  const lost = row('a', { sessionId: undefined, fingerprint: undefined })
  await queue.restore([{ row: lost, file: file('a.jpg') }])
  expect(log).toHaveLength(1)
  expect(log[0][1]).not.toBe('key-a')
})

test('a refused restart does not continue the old session later', async () => {
  const refuse = { isAxiosError: true, response: { status: 403, headers: {} } }
  const { queue, log, jobs } = restore({
    cancel: [refuse, answer('canceled')],
    create: [answer('completed')],
  })
  await queue.restore([{ row: row('a', { fingerprint: 'other' }), file: file('a.jpg') }])
  expect(jobs()[0].state).toBe('interrupted')
  await queue.resume('a')
  expect(log.map(([name]) => name)).toEqual(['cancel', 'cancel', 'create'])
  expect(jobs()[0].state).toBe('completed')
})

test('a cancel the reload interrupted is finished and never offered again', async () => {
  const saved = store(memory([row('a'), row('b', { state: 'canceling' })]))
  const { rows, canceling } = await saved.load()
  expect(rows.map(({ id }) => id)).toEqual(['a'])
  expect(canceling.map(({ id }) => id)).toEqual(['b'])
  const fail = (status) => ({ isAxiosError: true, response: { status, headers: {} } })
  const { queue, log, jobs } = restore({ cancel: [answer('canceled'), fail(404), fail(502)] })
  const done = await queue.discard([...canceling, row('gone'), row('busy')])
  // The one that failed stays stored for the next reload.
  expect(done.map(({ id }) => id)).toEqual(['b', 'gone'])
  expect(log).toEqual([
    ['cancel', 's-b'],
    ['cancel', 's-gone'],
    ['cancel', 's-busy'],
  ])
  expect(jobs()).toBeUndefined()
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
