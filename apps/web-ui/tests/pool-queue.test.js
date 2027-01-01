import { expect, test } from 'bun:test'

import { PoolQueue } from '../src/components/block/pools/pool-queue'
import { compactJobs, summarize } from '../src/components/block/pools/pool-summary'

const file = (name = 'a.txt') => new File(['abcde'], name)
const files = (count) => Array.from({ length: count }, (_, i) => file(`${i}.txt`))
const target = (wsId, poolId = `pool-${wsId}`) => ({ wsId, poolId, place: 'Pool' })
const answer = (state, extra) => ({
  id: 'u',
  state,
  offset: state === 'completed' ? 5 : 0,
  chunk_size: 1,
  failovers: 0,
  reason: '',
  ...extra,
})
const http = (status) =>
  Object.assign(new Error('http'), { isAxiosError: true, response: { status, headers: {} } })

function setup(api, limit) {
  const seen = { jobs: [], notified: 0, settled: [] }
  const queue = new PoolQueue(
    (job) => api(job),
    (jobs) => {
      seen.jobs = jobs
      seen.notified++
    },
    (job) => seen.settled.push(job.poolId),
    async () => {},
    limit
  )
  return { queue, seen, states: () => seen.jobs.map((job) => job.state) }
}

test('at most three files run at once, each one once, and the pool settles once', async () => {
  for (const [limit, peak] of [
    [undefined, 3],
    [1, 1],
  ]) {
    let running = 0
    let most = 0
    const keys = []
    const { queue, seen, states } = setup(
      () => ({
        create: async ({ idempotency_key }) => {
          keys.push(idempotency_key)
          most = Math.max(most, ++running)
          await Bun.sleep(1)
          running--
          return answer('completed')
        },
      }),
      limit
    )
    void queue.add(files(6), target('a'))
    await queue.add(files(4), target('a'))
    expect(most).toBe(peak)
    expect(states()).toEqual(Array(10).fill('completed'))
    expect(new Set(keys).size).toBe(10)
    expect(keys).toHaveLength(10)
    expect(seen.settled).toEqual(['pool-a'])
  }
})

test('cancelAll stops queued, active and paused files in one workspace only', async () => {
  let release
  const gate = new Promise((resolve) => (release = resolve))
  const canceled = []
  let paused = true
  const { queue, seen, states } = setup(({ wsId, id }) => ({
    create: async () => answer('uploading'),
    chunk: async (_, __, ___, signal) => {
      if (paused) throw http(403)
      await Promise.race([gate, new Promise((resolve) => (signal.onabort = resolve))])
      if (signal.aborted) throw new Error('aborted')
      return answer('completed')
    },
    status: async () => answer('uploading'),
    cancel: async () => {
      canceled.push([wsId, id])
      return answer('canceled')
    },
  }))
  await queue.add([file()], target('a'))
  expect(states()).toEqual(['interrupted'])
  paused = false
  seen.settled.length = 0
  void queue.add([file()], target('b'))
  const all = queue.add(files(5), target('a'))
  await Bun.sleep(5)
  expect(states().filter((state) => state === 'active')).toHaveLength(3)
  queue.cancelAll('a')
  queue.cancelAll('a')
  await Bun.sleep(5)
  expect(states()).toEqual(['canceled', 'active', ...Array(5).fill('canceled')])
  // Only the files with an open session are canceled on the server, each once.
  expect(canceled).toHaveLength(3)
  expect(new Set(canceled.map(([, id]) => id)).size).toBe(3)
  expect(seen.settled).toEqual(['pool-a'])
  release()
  await all
  expect(states()[1]).toBe('completed')
  expect(seen.settled).toEqual(['pool-a', 'pool-b'])
})

test('canceling the last waiting file still settles its pool', async () => {
  let finish
  const { queue, seen } = setup(
    ({ wsId }) => ({
      create: async () => {
        if (wsId === 'b') await new Promise((resolve) => (finish = resolve))
        return answer('completed')
      },
    }),
    1
  )
  void queue.add([file()], target('a'))
  void queue.add([file()], target('b'))
  const all = queue.add([file()], target('a'))
  await Bun.sleep(5)
  expect(seen.settled).toEqual([])
  queue.cancelAll('a')
  expect(seen.settled).toEqual(['pool-a'])
  finish()
  await all
})

test('retryFailed resumes what is safe and leaves uncertain files and other workspaces', async () => {
  let fixed = false
  const calls = []
  const { queue, states } = setup(({ wsId, file }) => ({
    create: async () => {
      calls.push(`${wsId}/${file.name}`)
      if (fixed) return answer('completed')
      if (file.name === 'paused') return answer('uploading')
      if (file.name === 'offline') throw http(403)
      return answer('failed', { reason: file.name })
    },
    chunk: async () => {
      throw http(403)
    },
    status: async () => answer('completed'),
  }))
  const names = ['paused', 'offline', 'expired', 'verification_failed', 'unconfirmed']
  await queue.add(names.map(file), target('a'))
  await queue.add([file('offline')], target('b'))
  expect(states()).toEqual(['interrupted', ...Array(5).fill('failed')])
  fixed = true
  calls.length = 0
  await queue.retryFailed('a')
  expect(states()).toEqual([...Array(3).fill('completed'), ...Array(3).fill('failed')])
  // The paused file continues its session instead of creating another.
  expect(calls).toEqual(['a/offline', 'a/expired'])
})

test('chunk progress is throttled while state changes are immediate', async () => {
  let offset = 0
  const { queue, seen } = setup(() => ({
    create: async () => answer('uploading'),
    chunk: async () => {
      if (offset === 50) await Bun.sleep(200)
      return ++offset > 50 ? answer('completed') : answer('uploading', { offset })
    },
  }))
  const all = queue.add([file()], target('a'))
  await Bun.sleep(20)
  expect(seen.notified).toBe(2) // queued, active
  await Bun.sleep(160)
  expect(seen.notified).toBe(3)
  expect(seen.jobs[0].upload.offset).toBe(50)
  await all
  expect(seen.jobs[0].state).toBe('completed')
  expect(seen.notified).toBe(4)
  await Bun.sleep(160)
  expect(seen.notified).toBe(4)
})

test('the summary counts bytes without canceled files and the compact list is bounded', () => {
  const job = (state, offset) => ({ state, file: file(), upload: offset && { offset } })
  const jobs = [
    ...Array.from({ length: 100 }, () => job('completed')),
    ...Array.from({ length: 100 }, () => job('failed', 3)),
    job('interrupted', 2),
    job('active', 3),
    job('canceling'),
    ...Array.from({ length: 100 }, () => job('queued')),
    job('canceled', 4),
  ]
  expect(summarize(jobs)).toEqual({
    sent: 505,
    total: 303 * 5,
    left: 502,
    percent: 33,
    active: 2,
    waiting: 100,
    failed: 101,
    done: 100,
  })
  const shown = compactJobs(jobs)
  expect(shown).toHaveLength(2 + 20 + 3 + 3)
  expect(shown).toEqual(jobs.filter((item) => shown.includes(item)))
  expect(compactJobs(jobs.slice(100, 103))).toHaveLength(3)
  expect(summarize([{ state: 'completed', file: new File([], 'empty') }]).percent).toBe(100)
})
