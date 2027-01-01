import { expect, test } from 'bun:test'

import { PoolQueue } from '../src/components/block/pools/pool-queue'
import { paceLabel, SpeedMeter } from '../src/components/block/pools/pool-rate'
import { transfer } from '../src/components/block/pools/pool-transfer'

const MB = 1024 * 1024
const files = (count) => Array.from({ length: count }, (_, i) => new File(['abcde'], `${i}.jpg`))
const target = { wsId: 'w', poolId: 'p', place: 'Pool' }
const answer = (state, extra) => ({
  id: 'u',
  state,
  offset: 0,
  chunk_size: 5,
  failovers: 0,
  reason: '',
  ...extra,
})
const http = (status, retryAfter) =>
  Object.assign(new Error('http'), {
    isAxiosError: true,
    response: { status, headers: { 'retry-after': retryAfter }, data: {} },
  })

/** A queue whose pauses end only when the test says so. */
function paused(api) {
  const waits = []
  let jobs = []
  const queue = new PoolQueue(
    () => api,
    (next) => (jobs = next),
    () => {},
    (ms) => new Promise((resolve) => waits.push({ ms, resolve }))
  )
  return { queue, waits, states: () => jobs.map((job) => job.state) }
}

test('one 429 pauses every file for Retry-After and none of them fails', async () => {
  let calls = 0
  let limited = true
  const { queue, waits, states } = paused({
    create: async () => {
      calls++
      if (limited) throw http(429, '42')
      return answer('completed')
    },
  })
  const all = queue.add(files(30), target)
  await Bun.sleep(5)
  expect(calls).toBe(3)
  expect(queue.pace('w', Date.now()).held).toBeGreaterThan(41_000)
  for (const { ms } of waits) {
    expect(ms).toBeGreaterThanOrEqual(42_000)
    expect(ms).toBeLessThan(43_000)
  }
  // A file added during the pause waits too.
  void queue.add(files(1), target)
  await Bun.sleep(5)
  expect(calls).toBe(3)
  expect(states()).not.toContain('failed')
  limited = false
  for (const { resolve } of waits) resolve()
  await all
  expect(calls).toBe(3 + 31)
  expect(new Set(states())).toEqual(new Set(['completed']))
  expect(queue.pace('w', Date.now()).held).toBe(0)
})

test('canceling during a pause ends files without a session at once', async () => {
  let calls = 0
  const { queue, states } = paused({
    create: async () => {
      calls++
      throw http(429, '60')
    },
  })
  const all = queue.add(files(5), target)
  await Bun.sleep(5)
  queue.cancelAll('w')
  await all
  expect(states()).toEqual(Array(5).fill('canceled'))
  expect(calls).toBe(3)
})

test('a rate limit without end stops the file after a bounded number of tries', async () => {
  const waits = []
  const result = transfer(
    {
      create: async () => {
        throw http(429)
      },
    },
    {
      file: files(1)[0],
      key: 'k',
      signal: new AbortController().signal,
      onUpdate() {},
      wait: async (ms) => void waits.push(ms),
    }
  )
  await expect(result).rejects.toThrow('http')
  expect(waits).toHaveLength(20)
  expect(waits.slice(0, 7).map((ms) => Math.floor(ms / 1000))).toEqual([1, 2, 4, 8, 16, 30, 30])
})

test('cancelAll closes many open sessions at most three at a time and honors a 429', async () => {
  let running = 0
  let most = 0
  let canceled = 0
  let open = true
  const { queue, waits, states } = paused({
    create: async () => answer('uploading'),
    chunk: async () => {
      throw http(403)
    },
    cancel: async () => {
      most = Math.max(most, ++running)
      await Bun.sleep(1)
      running--
      canceled++
      if (canceled === 10 && open) {
        open = false
        throw http(429, '5')
      }
      return answer('canceled')
    },
  })
  await queue.add(files(60), target)
  expect(new Set(states())).toEqual(new Set(['interrupted']))
  queue.cancelAll('w')
  await Bun.sleep(100)
  expect(most).toBe(3)
  // Only requests already on their way may still finish.
  expect(canceled).toBeLessThanOrEqual(13)
  waits[0].resolve()
  await Bun.sleep(150)
  expect(most).toBe(3)
  expect(canceled).toBe(61)
  expect(new Set(states())).toEqual(new Set(['canceled']))
})

test('speed is smoothed, needs a few seconds and falls to zero when nothing is sent', () => {
  const meter = new SpeedMeter()
  meter.reset(0)
  meter.add(MB, 0, 1000)
  expect(meter.rate(1000)).toBe(0)
  for (let second = 2; second <= 40; second++) meter.add(MB, 0, second * 1000)
  expect(meter.rate(40_000)).toBe(MB)
  meter.add(10 * MB, 0, 40_500)
  expect(meter.rate(40_500)).toBeLessThan(1.5 * MB)
  expect(meter.rate(55_000)).toBeLessThan(MB)
  expect(meter.rate(80_000)).toBe(0)
  meter.reset(80_000)
  meter.add(6 * MB, 0, 82_000)
  expect(meter.rate(83_000)).toBe(2 * MB)
})

test('large chunks give a steady speed, and a real stall still shows', () => {
  const meter = new SpeedMeter()
  meter.reset(0)
  // One 8 MiB chunk every 16 seconds is 0.5 MB/s, also while the next one is on its way.
  for (let at = 16_000; at <= 96_000; at += 16_000) {
    meter.add(8 * MB, 16_000, at)
    for (const later of [0, 5000, 15_000]) expect(meter.rate(at + later)).toBe(MB / 2)
  }
  expect(meter.rate(96_000 + 32_000)).toBeLessThan(MB / 3)
  expect(meter.rate(96_000 + 46_000)).toBe(0)
})

test('the pace label shows speed, time left, pauses and unknown speed', () => {
  expect(paceLabel(4.2 * MB, 4.2 * MB * 45)).toBe('4.2 MB/s · ~45s left')
  expect(paceLabel(850 * 1024, 850 * 1024 * 700)).toBe('850 KB/s · ~12m left')
  expect(paceLabel(MB, MB * 7200)).toBe('1 MB/s · ~2h left')
  expect(paceLabel(MB, MB * 7300)).toBe('1 MB/s · ~2h 2m left')
  expect(paceLabel(0, MB)).toBe('Calculating…')
  expect(paceLabel(MB, 0)).toBe('Finishing…')
  expect(paceLabel(MB, MB, 41_200)).toBe('Server is busy. Continues in 42s')
})
