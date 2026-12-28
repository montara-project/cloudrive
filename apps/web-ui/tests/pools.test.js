import { expect, test } from 'bun:test'

import { actionLabel, percent, reasonLabel } from '../src/components/block/pools/pool-model'
import { canRetryJob, PoolQueue } from '../src/components/block/pools/pool-queue'
import { transfer } from '../src/components/block/pools/pool-transfer'

const up = (offset, extra) => ({
  id: 'u',
  pool_id: 'p',
  size: 5,
  state: 'uploading',
  offset,
  chunk_size: 2,
  failovers: 0,
  reason: '',
  ...extra,
})
const http = (status, code, data) =>
  Object.assign(new Error('http'), {
    isAxiosError: true,
    response: { status, headers: {}, data: { code, data } },
  })
const file = (text = 'abcde', name = 'a.txt') => new File([text], name)

// Each call consumes the next scripted answer; the log shows what was sent.
function fake(script) {
  const log = []
  const step = async (name, ...args) => {
    log.push([name, ...args])
    const next = script.shift()
    const value = typeof next === 'function' ? await next() : next
    if (value instanceof Error) throw value
    return value
  }
  return {
    log,
    create: (body) => step('create', body.idempotency_key),
    chunk: async (_, offset, blob) => step('chunk', offset, await blob.text()),
    status: () => step('status'),
    cancel: () => step('cancel'),
  }
}
function send(api, extra) {
  const waits = []
  const result = transfer(api, {
    file: file(),
    key: 'k',
    signal: new AbortController().signal,
    onUpdate() {},
    wait: async (ms) => void waits.push(ms),
    ...extra,
  })
  return { result, waits }
}
const done = up(5, { state: 'completed', file_id: 'f' })

test('chunks follow the server offset and restart after failover', async () => {
  const api = fake([
    up(0),
    up(2),
    up(0, { failovers: 1 }),
    up(2, { failovers: 1 }),
    up(4, { failovers: 1 }),
    done,
  ])
  expect((await send(api).result).state).toBe('completed')
  expect(api.log.slice(1)).toEqual([
    ['chunk', 0, 'ab'],
    ['chunk', 2, 'cd'],
    ['chunk', 0, 'ab'],
    ['chunk', 2, 'cd'],
    ['chunk', 4, 'e'],
  ])
})

test('a lost answer asks for status before sending more bytes', async () => {
  const api = fake([up(0), new Error('network'), up(2), up(4), new Error('network'), done])
  const { result, waits } = send(api)
  expect((await result).file_id).toBe('f')
  expect(api.log.map(([name]) => name)).toEqual([
    'create',
    'chunk',
    'status',
    'chunk',
    'chunk',
    'status',
  ])
  expect(waits).toEqual([1000, 1000])
})

test('a fully sent but open file is settled with empty chunks, without resending bytes', async () => {
  const api = fake([up(0), up(2), up(4), up(5), up(5), done])
  await send(api).result
  expect(api.log.slice(-3)).toEqual([
    ['chunk', 4, 'e'],
    ['chunk', 5, ''],
    ['chunk', 5, ''],
  ])
})

test('an empty file sends one empty chunk', async () => {
  const api = fake([up(0, { size: 0 }), { ...done, size: 0, offset: 0 }])
  await send(api, { file: file('') }).result
  expect(api.log[1]).toEqual(['chunk', 0, ''])
})

test('busy answers back off exponentially and stop after six tries', async () => {
  const api = fake([up(0), ...Array.from({ length: 7 }, () => http(429, 'provider_busy', up(0)))])
  const { result, waits } = send(api)
  await expect(result).rejects.toThrow('http')
  expect(waits).toEqual([1000, 2000, 4000, 8000, 16000, 30000])
})

test('status that never advances does not hide failing chunks', async () => {
  const api = fake([
    up(0),
    ...Array.from({ length: 20 }, (_, i) => (i % 2 ? up(0) : new Error('network'))),
  ])
  await expect(send(api).result).rejects.toThrow('network')
  expect(api.log.filter(([name]) => name === 'chunk')).toHaveLength(7)
})

test('definite rejections are not retried and a final state inside an error is used', async () => {
  const rejected = fake([http(409, 'name_exists')])
  await expect(send(rejected).result).rejects.toThrow('http')
  expect(rejected.log).toHaveLength(1)
  const finished = fake([up(0), http(409, 'finished', done)])
  expect((await send(finished).result).state).toBe('completed')
})

test('cancel goes through the server, which can report that the file was saved', async () => {
  const controller = new AbortController()
  const api = fake([
    up(0),
    () => {
      controller.abort()
      return new Error('aborted')
    },
    http(409, 'busy'),
    done,
  ])
  expect((await send(api, { signal: controller.signal }).result).state).toBe('completed')
  expect(api.log.slice(-2)).toEqual([['cancel'], ['cancel']])
})

test('cancel during create still closes the created session', async () => {
  const controller = new AbortController()
  const api = fake([
    () => {
      controller.abort()
      return up(0)
    },
    up(0, { state: 'canceled' }),
  ])
  expect((await send(api, { signal: controller.signal }).result).state).toBe('canceled')
  expect(api.log.map(([name]) => name)).toEqual(['create', 'cancel'])
})

function queue(script) {
  const api = fake(script)
  let jobs = []
  const settled = []
  const q = new PoolQueue(
    () => api,
    (next) => (jobs = next),
    (id) => settled.push(id),
    async () => {}
  )
  return { api, q, settled, jobs: () => jobs }
}

test('resume continues the open session and retry after a final state uses a new one', async () => {
  const { api, q, jobs, settled } = queue([
    up(0),
    http(403),
    up(2),
    up(4),
    up(4, { state: 'failed', reason: 'expired' }),
    up(0),
    done,
  ])
  await q.add([file()], { poolId: 'p', place: 'Pool' })
  expect(jobs()[0].state).toBe('interrupted')
  await q.resume(jobs()[0].id)
  expect(jobs()[0]).toMatchObject({ state: 'failed', reason: 'expired' })
  await q.resume(jobs()[0].id)
  expect(jobs()[0].state).toBe('completed')
  const keys = api.log.filter(([name]) => name === 'create').map(([, key]) => key)
  expect(keys).toHaveLength(2)
  expect(keys[1]).not.toBe(keys[0])
  expect(api.log[2]).toEqual(['status'])
  expect(settled).toEqual(['p', 'p', 'p'])
})

test('uncertain files offer no retry, queued files cancel locally, clear keeps open sessions', async () => {
  for (const reason of ['verification_failed', 'unconfirmed'])
    expect(canRetryJob({ state: 'failed', reason })).toBe(false)
  expect(canRetryJob({ state: 'failed', reason: 'expired' })).toBe(true)
  const { api, q, jobs } = queue([up(0), http(403), up(0, { state: 'canceled' })])
  const sending = q.add([file(), file('x', 'b.txt')], { poolId: 'p', place: 'Pool' })
  q.cancel(jobs()[1].id)
  await sending
  expect(jobs().map((j) => j.state)).toEqual(['interrupted', 'canceled'])
  q.clear()
  expect(jobs()).toHaveLength(1)
  q.cancel(jobs()[0].id)
  await Bun.sleep(5)
  expect(jobs()[0].state).toBe('canceled')
  expect(api.log.at(-1)[0]).toBe('cancel')
})

test('unknown codes stay readable and unknown capacity stays unknown', () => {
  expect(actionLabel('new_action')).toBe('New action')
  expect(reasonLabel('some_new_code')).toBe('Some new code')
  expect(percent(null, 10)).toBeNull()
  expect(percent(0, null)).toBeNull()
  expect(percent(5, 10)).toBe(50)
})
